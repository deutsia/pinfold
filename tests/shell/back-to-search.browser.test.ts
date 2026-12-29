import type { Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { drawnPin, seed, visit } from '../feed/screens.ts';
import { nativeBack, settled, startHarness, type Harness } from '../harness/browser.ts';

let app: Harness;
beforeAll(async () => {
	app = await startHarness();
});
afterAll(() => app?.close());

const ON = { config: { mode: 'instance', base: 'https://pics.example.org', images: 'query' } } as const;
const LINE = 'The instance is off now, so nothing was loaded yet.';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const go = (page: Page) => button(page, 'Search with Pinterest');
const line = (page: Page) => page.getByText(LINE);
const place = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name });
/** Everything that asked Pinterest for something: requests of the app, pictures fetched ahead, and pictures. */
async function open(path: string, o: Parameters<typeof seed>[0] = {}) {
	const opened = await app.open(path, { seed: seed({ route: ON, ...o }) });
	const { page } = opened;
	let pictures = 0;
	page.on('request', (r) => void (r.url().includes('/_pf/') && pictures++));
	const sent = async () => {
		const [api, ahead] = await page.evaluate(() => {
			const { requests, prefetched } = window.__pinfold.router;
			return [requests.filter((r) => r.kind !== 'instance-search').length, prefetched.length];
		});
		return { api, ahead, pictures };
	};
	return { ...opened, sent };
}
type Sent = Awaited<ReturnType<typeof open>>['sent'];
/** Long enough for a search, for suggestions and for the pictures of both. */
async function staysQuiet(page: Page, sent: Sent, move: () => Promise<unknown>) {
	await page.waitForTimeout(600);
	const before = await sent();
	await move();
	await line(page).waitFor();
	await page.waitForTimeout(900);
	expect(await sent()).toEqual(before);
}
async function turnOffInSettings(page: Page) {
	await visit(page, '/settings/instance');
	await page.getByRole('switch').click();
	const yes = page.getByRole('alertdialog').getByRole('button', { name: 'Turn off' });
	await yes.click();
	await page.locator('.toast').getByText('Instance turned off').waitFor();
}
async function searchFor(page: Page, words: string) {
	const field = page.getByRole('searchbox');
	await field.fill(words);
	await field.press('Enter');
	await page.waitForURL((u) => u.searchParams.get('q') === words);
	await settled(page);
}
const pictures = (page: Page) => page.locator('main [data-pin]').first().waitFor();
/** What Pinterest was asked to search for, without further pages. */
const words = (page: Page) => page.evaluate(() => [...new Set(
	window.__pinfold.router.requests.filter((r) => r.kind === 'api').map((r) => JSON.parse(new URL(r.url).searchParams.get('data')!).options.query).filter(Boolean))] as string[]);
/** The instance sends pictures with words, so that there is something to search for under More like this. */
const withWords = (page: Page) => page.evaluate(() => {
	const image = (n: number) =>
		`<img src="https://i.pinimg.com/736x/aa/bb/cc/${String(n).padStart(32, 'a')}.jpg" width="736" height="900" alt="Blue mug ${n}">`;
	window.__pinfold.router.handler = ({ kind }) =>
		kind === 'instance-search' ? { status: 200, body: `<form action="search.php"></form>${[1, 2, 3, 4].map(image).join('')}` } : null;
});

test('several searches in a row, turned off in Settings: each one waits for a tap of its own', async () => {
	const { page, problems, close, sent } = await open('/search');
	await searchFor(page, 'red cups');
	await pictures(page);
	await searchFor(page, 'blue vases');
	await pictures(page);
	await turnOffInSettings(page);
	await staysQuiet(page, sent, () => nativeBack(page));
	expect(await page.getByRole('searchbox').inputValue()).toBe('blue vases');
	expect(await page.getByRole('tab').count()).toBe(0);
	// A link from another app to the same search is no yes to Pinterest.
	const link = { kind: 'link', value: 'https://www.pinterest.com/search/pins/?q=blue%20vases' } as const;
	await staysQuiet(page, sent, () => page.evaluate((i) => window.__pinfold.device.emitIncoming(i), link));
	await go(page).click();
	await pictures(page);
	expect(await words(page)).toEqual(['blue vases']);
	expect(await page.getByRole('tab').count()).toBe(4);

	await staysQuiet(page, sent, () => nativeBack(page));
	expect(await page.getByRole('searchbox').inputValue()).toBe('red cups');
	// Words that are typed now are searched at once.
	await searchFor(page, 'green plates');
	await pictures(page);
	expect(await words(page)).toEqual(['blue vases', 'green plates']);
	await staysQuiet(page, sent, () => nativeBack(page));
	// The same words count as well, when they are entered again.
	await page.getByRole('searchbox').press('Enter');
	await pictures(page);
	expect(await words(page)).toEqual(['blue vases', 'green plates', 'red cups']);
	expect(problems).toEqual([]);
	await close();
});

test('turned off on a board: the board opens, the search behind it waits, also when it comes back through the tabs', async () => {
	const { page, problems, close, sent } = await open('/search');
	await searchFor(page, 'red cups');
	await pictures(page);
	await visit(page, '/board/alder/spring-table');
	await button(page, 'Turn off the instance').click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Turn off' }).click();
	await pictures(page);
	await staysQuiet(page, sent, () => nativeBack(page));

	await place(page, 'Library').click();
	await page.waitForURL('**/library');
	await settled(page);
	await staysQuiet(page, sent, () => place(page, 'Search').click());
	expect(await words(page)).not.toContain('red cups');
	await go(page).click();
	await pictures(page);
	expect((await words(page)).at(-1)).toBe('red cups');

	// Answered once, it is not asked again.
	await place(page, 'Library').click();
	await page.waitForURL('**/library');
	await place(page, 'Search').click();
	await pictures(page);
	expect(await line(page).count()).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

test('the app starts again on such a search', async () => {
	const { page, problems, close, sent } = await open('/search');
	await searchFor(page, 'red cups');
	await pictures(page);
	await page.addInitScript(() => {
		window.__pinfoldSeed!.route = { config: { mode: 'direct' } };
	});
	await page.reload();
	await line(page).waitFor();
	await page.waitForTimeout(900);
	expect((await sent()).api + (await sent()).ahead).toBe(0);
	await go(page).click();
	await pictures(page);
	expect(await words(page)).toEqual(['red cups']);
	// The answer is kept, too.
	await page.reload();
	await pictures(page);
	expect(await line(page).count()).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

test('no suggestions for the old words, but for new ones', async () => {
	const { page, close, sent } = await open('/search', { settings: { onlineSuggestions: true } });
	await searchFor(page, 'red cups');
	await pictures(page);
	await turnOffInSettings(page);
	await staysQuiet(page, sent, () => nativeBack(page));
	const before = (await sent()).api;
	const field = page.getByRole('searchbox');
	await field.press('End');
	await field.press('Backspace');
	await page.waitForTimeout(900);
	expect((await sent()).api).toBe(before);
	await nativeBack(page);
	await line(page).waitFor();
	await field.press('End');
	await field.press('Backspace');
	await field.fill('');
	await field.pressSequentially('plates');
	await expect.poll(async () => (await sent()).api).toBeGreaterThan(before);
	const terms = await page.evaluate(() =>
		window.__pinfold.router.requests.filter((r) => r.kind === 'api').map((r) => JSON.parse(new URL(r.url).searchParams.get('data')!).options.term));
	expect(terms.every((term) => 'plates'.startsWith(term))).toBe(true);
	await close();
});

test('More like this waits, with the picture it was for', async () => {
	const { page, problems, close, sent } = await open('/search');
	await withWords(page);
	await searchFor(page, 'mugs');
	await page.locator('main [data-pin]').first().click();
	await page.waitForURL('**/pin/**');
	await page.getByRole('heading', { name: 'More like this' }).waitFor();
	await expect.poll(() => page.evaluate(() => window.__pinfold.router.requests.length)).toBe(2);
	await pictures(page);
	await turnOffInSettings(page);
	await staysQuiet(page, sent, () => nativeBack(page));
	expect(await page.locator('main img').count()).toBe(0);
	await staysQuiet(page, sent, () => nativeBack(page));
	expect(await page.getByRole('searchbox').inputValue()).toBe('mugs');
	expect(problems).toEqual([]);
	await close();
});

test('More like this after the tap; a saved picture stays on the screen', async () => {
	const saved = drawnPin(1);
	const { page, problems, close, sent } = await open(`/pin/${saved.id}`, { saved: [saved] });
	await page.getByRole('heading', { name: 'More like this' }).waitFor();
	await pictures(page);
	await turnOffInSettings(page);
	await page.waitForTimeout(600);
	const { api } = await sent();
	await nativeBack(page);
	await line(page).waitFor();
	await page.getByRole('button', { name: /^Saved/ }).first().waitFor();
	await page.waitForTimeout(900);
	expect((await sent()).api).toBe(api);
	// Nor is its copy replaced, before the tap.
	const renewed = () => page.evaluate(() => window.__pinfold.router.renewed);
	expect(await renewed()).toEqual([]);
	await go(page).click();
	await pictures(page);
	expect((await sent()).api).toBeGreaterThan(api);
	expect(await renewed()).toEqual([expect.stringContaining('sample1.jpg')]);
	expect(problems).toEqual([]);
	await close();
});

test.each([true, false])('a saved picture that waits asks nobody for any size of it (copy on the phone: %s)', async (copy) => {
	const at = (size: string) => `https://i.pinimg.com/${size}/aa/bb/cc/sample1.jpg`;
	const sizes = [{ url: at('236x'), w: 236, h: 354 }, { url: at('474x'), w: 474, h: 711 }, { url: at('originals'), w: 1000, h: 1500 }];
	// The second one is from an instance, so it has no similar pictures.
	const saved = [drawnPin(1), { ...drawnPin(1), id: 'img_0123456789abcdef' }].map((pin) => ({ ...pin, image: { sizes, original: null } }));
	for (const pin of saved) {
		const { page, problems, close } = await open(`/pin/${pin.id}`, { saved: [pin] });
		await page.locator('.stage img.shown').first().waitFor({ state: 'attached' });
		await turnOffInSettings(page);
		const asked: string[] = [];
		await page.route(/\/_pf\/.*sample1\.jpg/, (route) => {
			const url = new URL(route.request().url());
			if (url.search !== '?own') asked.push(url.pathname);
			return url.search === '?own' && !copy ? route.fulfill({ status: 404 }) : route.fallback();
		});
		await nativeBack(page);
		await line(page).waitFor();
		await page.addStyleTag({ content: 'main { min-height: 300vh }' });
		await page.evaluate(() => scrollTo(0, innerHeight * 1.5));
		await page.locator('.top .who').waitFor();
		await page.waitForTimeout(4000);
		await page.evaluate(() => scrollTo(0, 0));
		await button(page, 'More actions').click();
		await page.getByRole('dialog').waitFor();
		await nativeBack(page);
		await page.getByRole('dialog').waitFor({ state: 'detached' });
		await button(page, 'Open picture full screen').click({ position: { x: 20, y: 200 } });
		await page.waitForTimeout(600);
		expect(await page.locator('.viewer img.shown').count()).toBe(copy ? 1 : 0);
		await nativeBack(page);
		expect(asked).toEqual([]);
		expect(await page.locator('.stage img.shown').count()).toBe(copy ? 1 : 0);

		const load = page.locator('.stage').getByRole('button', { name: 'Load from Pinterest' });
		expect(await load.count()).toBe(copy ? 0 : 1);
		await (copy ? go(page) : load).click();
		await line(page).waitFor({ state: 'detached' });
		if (!copy) await expect.poll(() => asked.length).toBeGreaterThan(0);
		await page.locator('.stage img.shown').first().waitFor({ state: 'attached' });
		expect(problems).toEqual([]);
		await close();
	}
});

test('a saved GIF stands still and further pictures of a saved pin wait, until a tap', async () => {
	const gif = { ...drawnPin(1), gif: { url: 'https://i.pinimg.com/originals/aa/bb/cc/moving1.gif', w: 400, h: 400 } };
	const several = { ...drawnPin(2), slides: [2, 21, 22].map((n) => drawnPin(n).image) };
	for (const pin of [gif, several]) {
		const { page, problems, close } = await open(`/pin/${pin.id}`, { saved: [pin] });
		await page.locator('.stage img.shown').first().waitFor({ state: 'attached' });
		await turnOffInSettings(page);
		const asked: string[] = [];
		page.on('request', (r) => void (/moving1|sample21/.test(r.url()) && asked.push(r.url())));
		const ahead = () => page.evaluate(() => window.__pinfold.router.prefetched.length);
		const before = await ahead();
		await nativeBack(page);
		await line(page).waitFor();
		await page.waitForTimeout(900);
		expect([asked, await ahead()]).toEqual([[], before]);
		if (pin === gif) await button(page, 'Play the moving picture').click();
		else await go(page).click();
		await expect.poll(async () => asked.length + (await ahead()) - before).toBeGreaterThan(0);
		expect(problems).toEqual([]);
		await close();
	}
});

test('a yes on the screen itself is enough for it, but not for the search behind it', async () => {
	const video = drawnPin(3);
	const { page, problems, close, sent } = await open('/search', { saved: [video] });
	await searchFor(page, 'red cups');
	await pictures(page);
	await visit(page, `/pin/${video.id}`);
	await button(page, 'Play video').click();
	await button(page, 'Turn off the instance').click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Turn off' }).click();
	await expect.poll(() => page.evaluate(() => window.__pinfold.player.played.length)).toBe(1);
	expect(await line(page).count()).toBe(0);
	await staysQuiet(page, sent, () => nativeBack(page));
	expect(problems).toEqual([]);
	await close();
});

test('a search made without an instance is simply there again', async () => {
	const { page, close } = await open('/search', { route: {} });
	await searchFor(page, 'red cups');
	await pictures(page);
	await visit(page, '/settings/instance');
	await page.getByRole('switch').click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Use it' }).click();
	await page.locator('.toast').getByText(/^Now using/).waitFor();
	await page.getByRole('switch').click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Turn off' }).click();
	await page.locator('.toast').getByText('Instance turned off').waitFor();
	await nativeBack(page);
	await pictures(page);
	expect(await line(page).count()).toBe(0);
	await close();
});

const load = (page: Page) => button(page, 'Load from Pinterest');
const boardOf = (page: Page) => page.locator('[data-screen=board] [data-pin]').first();
const PIN = '/pin/23292123068924021';
const SHORT = 'https://pin.it/abc123';
const linkTo = (url: string) => `/link?to=${encodeURIComponent(url)}`;
/** Addresses the app itself asked for, without what the instance was asked. */
const addresses = (page: Page) => page.evaluate(() =>
	window.__pinfold.router.requests.filter((r) => r.kind !== 'instance-search').map((r) => decodeURIComponent(r.url)));

test('a board, a person and a picture link wait too, and each one only loads itself', async () => {
	const { page, problems, close, sent } = await open('/person/birch');
	await button(page, 'Turn off the instance').waitFor();
	await visit(page, '/board/alder/spring-table');
	await button(page, 'Turn off the instance').waitFor();
	await visit(page, PIN);
	await button(page, 'Turn off the instance').waitFor();
	await turnOffInSettings(page);
	expect((await sent()).api).toBe(0);

	await staysQuiet(page, sent, () => nativeBack(page));
	expect(new URL(page.url()).pathname).toBe(PIN);
	expect(await go(page).count()).toBe(0);
	await load(page).click();
	await page.getByRole('heading', { name: 'More like this' }).waitFor();
	await pictures(page);
	expect((await addresses(page)).every((a) => !a.includes('birch') && !a.includes('spring-table'))).toBe(true);

	await staysQuiet(page, sent, () => nativeBack(page));
	expect(await page.getByRole('button', { name: /save all/i }).count()).toBe(0);
	await load(page).click();
	await boardOf(page).waitFor();
	expect((await addresses(page)).some((a) => a.includes('birch'))).toBe(false);

	await staysQuiet(page, sent, () => nativeBack(page));
	expect(await page.getByRole('tab').count()).toBe(0);
	await button(page, 'More actions').click();
	await page.getByRole('button', { name: 'Share link' }).waitFor();
	expect(await page.getByRole('button', { name: 'Refresh' }).count()).toBe(0);
	await nativeBack(page);
	await load(page).click();
	await page.locator('[data-board]').first().waitFor();
	expect(problems).toEqual([]);
	await close();
});

test('a followed person and board show their names, but no face', async () => {
	const avatar = 'https://i.pinimg.com/75x75_RS/aa/bb/cc/face.jpg';
	const { page, problems, close, sent } = await open('/person/birch', {
		follows: [
			{ kind: 'person', key: 'person:birch', person: { username: 'birch', name: 'Birch Lane', avatar }, addedAt: 1 },
			{ kind: 'board', key: 'board:alder/spring-table', board: { id: '500', name: 'Spring table', username: 'alder', slug: 'spring-table' }, addedAt: 1 }
		]
	});
	await button(page, 'Turn off the instance').waitFor();
	await visit(page, '/board/alder/spring-table');
	await button(page, 'Turn off the instance').waitFor();
	await turnOffInSettings(page);
	await staysQuiet(page, sent, () => nativeBack(page));
	await page.getByRole('heading', { name: 'Spring table' }).waitFor();
	await staysQuiet(page, sent, () => nativeBack(page));
	await page.getByRole('heading', { name: 'Birch Lane' }).waitFor();
	expect(await page.locator('main img').count()).toBe(0);
	await load(page).click();
	await page.locator('[data-board]').first().waitFor();
	expect(problems).toEqual([]);
	await close();
});

test('the app starts again on such a board', async () => {
	const { page, problems, close, sent } = await open('/board/alder/spring-table');
	await button(page, 'Turn off the instance').waitFor();
	await page.addInitScript(() => {
		window.__pinfoldSeed!.route = { config: { mode: 'direct' } };
	});
	await page.reload();
	await line(page).waitFor();
	await page.waitForTimeout(900);
	expect((await sent()).api).toBe(0);
	await load(page).click();
	await boardOf(page).waitFor();
	expect(problems).toEqual([]);
	await close();
});

test('a short link waits, and one tap leads all the way, also to a picture that waited itself', async () => {
	const { page, problems, close, sent } = await open(PIN);
	await button(page, 'Turn off the instance').waitFor();
	await visit(page, linkTo(SHORT));
	await page.getByText("Short links don't work with an instance.").waitFor();
	await turnOffInSettings(page);
	await staysQuiet(page, sent, () => nativeBack(page));
	expect((await sent()).api).toBe(0);
	await load(page).click();
	await page.waitForURL(`**${PIN}`);
	await page.getByRole('heading', { name: 'More like this' }).waitFor();
	await pictures(page);
	expect(await line(page).count()).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

test.each([
	['/board/alder/spring-table', '[data-screen=board] [data-pin]'], ['/person/birch', '[data-board]'], [PIN, 'main [data-pin]'],
	[linkTo(SHORT), 'main [data-pin]']
])('the instance goes off only when %s is there again', async (path, shown) => {
	const { page, problems, close, sent } = await open(path);
	await button(page, 'Turn off the instance').waitFor();
	await visit(page, '/settings/instance');
	await page.evaluate(() => {
		window.__pinfold.router.changeWaits = new Promise((done) => Object.assign(window, { letChange: done }));
	});
	await page.getByRole('switch').click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Turn off' }).click();
	await page.getByRole('alertdialog').waitFor({ state: 'detached' });
	await nativeBack(page);
	await button(page, 'Turn off the instance').waitFor();
	await staysQuiet(page, sent, () => page.evaluate(() => (window as unknown as { letChange(): void }).letChange()));
	expect((await sent()).api).toBe(0);
	await load(page).click();
	await page.locator(shown).first().waitFor();
	expect(await page.getByText(/try again/i).count()).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

test('a board and a person opened without an instance are simply there again', async () => {
	const { page, close } = await open('/person/birch', { route: {} });
	await page.locator('[data-board]').first().waitFor();
	await visit(page, '/board/alder/spring-table');
	await boardOf(page).waitFor();
	await visit(page, '/settings/instance');
	await page.getByRole('switch').click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Use it' }).click();
	await page.locator('.toast').getByText(/^Now using/).waitFor();
	await page.getByRole('switch').click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Turn off' }).click();
	await page.locator('.toast').getByText('Instance turned off').waitFor();
	await nativeBack(page);
	await boardOf(page).waitFor();
	await nativeBack(page);
	await page.locator('[data-board]').first().waitFor();
	expect(await line(page).count()).toBe(0);
	await close();
});
