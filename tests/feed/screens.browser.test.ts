import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { CannedReply } from '../../src/lib/native/fake/control.ts';
import type { RouterCode } from '../../src/lib/native/router.ts';
import { startHarness, type Harness, type OpenApp } from '../harness/browser.ts';
import { drawnPictures } from '../ui/art.ts';
import { drawnAnswers, drawnPin, rawPin, seed, topic, visit } from './screens.ts';

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
/** Set it to a folder to keep a picture of every screen that is checked. */
const SHOTS = process.env.PINFOLD_SHOTS;

let app: Harness;
beforeAll(async () => {
	app = await startHarness();
	if (SHOTS) mkdirSync(SHOTS, { recursive: true });
});
afterAll(() => app?.close());

const main = (page: Page) => page.locator('main');
const field = (page: Page) => page.getByRole('searchbox');
const NEW = /^Show \d+ new pictures?$/;
const requests = (page: Page) => page.evaluate(() => window.__pinfold.router.requests.map((r) => r.url));
const pins = (n: number, from = 0) => Array.from({ length: n }, (_, i) => drawnPin(from + i));

test('a new user sees pictures on Home without typing, and more when scrolling', async () => {
	const { page, problems, close } = await app.open('/', { seed: seed() });
	await expect.poll(() => page.locator('main li img.shown').count(), { timeout: 10_000 }).toBeGreaterThan(3);
	expect(await page.locator('h1').innerText()).toBe('Home');
	expect(await page.getByText(/trending/i).count()).toBe(0);
	const first = (await requests(page)).length;
	expect(first).toBeLessThanOrEqual(6);
	await expect.poll(async () => {
		await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
		return (await requests(page)).length;
	}).toBeGreaterThan(first);
	expect(problems).toEqual([]);
	await close();
});

test('the first topics fill Home; what is unfollowed stays in the list until it is left', async () => {
	const { page, problems, close } = await app.open('/', { seed: seed() });
	await page.getByText("You don't follow anything").waitFor();
	await page.getByRole('link', { name: 'Follow topics' }).click();
	await page.getByRole('heading', { name: 'Topics to follow' }).waitFor();
	const names = () => page.locator('main .title').allInnerTexts();
	const tile = page.getByRole('button', { name: 'Follow Ceramics', exact: true });
	await tile.scrollIntoViewIfNeeded();
	const top = async () => Math.round((await tile.boundingBox())!.y);
	const before = await top();
	await tile.click();
	await expect.poll(names).toEqual(['Ceramics']);
	expect(await tile.getAttribute('aria-pressed')).toBe('true');
	expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);

	const typed = page.getByLabel('Topic, @name or Pinterest link');
	await typed.fill('small  garden paths');
	await typed.press('Enter');
	await expect.poll(names).toEqual(['Small garden paths', 'Ceramics']);
	expect(await typed.inputValue()).toBe('');
	await typed.fill('https://www.pinterest.com/pin/1234/');
	await typed.press('Enter');
	await page.getByRole('alert').getByText('This link opens a picture.').waitFor();
	expect(await page.getByRole('link', { name: 'Open picture' }).getAttribute('href')).toBe('/pin/1234');
	await typed.fill('travel');
	expect(await page.getByRole('alert').count()).toBe(0);
	await typed.press('Enter');
	await page.getByRole('button', { name: 'Unfollow Travel' }).click();
	await page.getByText('Not followed any more').waitFor();
	expect(await names()).toEqual(['Travel', 'Small garden paths', 'Ceramics']);
	await page.getByRole('button', { name: 'Go back' }).click();

	await page.waitForURL((u) => u.pathname === '/');
	await expect.poll(() => page.locator('h1').innerText()).toBe('Home');
	await expect.poll(() => page.getByRole('tab').allInnerTexts()).toEqual(['All', 'Small garden paths', 'Ceramics']);
	expect(await page.getByRole('button', { name: NEW }).count()).toBe(0);
	await page.getByRole('tab', { name: 'ceramics' }).click();
	await expect.poll(async () => (await requests(page)).at(-1)).toMatch(/ceramics/);
	await page.locator('main li').first().waitFor();
	await page.getByRole('link', { name: 'Edit' }).click();
	await expect.poll(names).toEqual(['Small garden paths', 'Ceramics']);
	expect(problems).toEqual([]);
	await close();
});

test('after hiding a picture the keyboard goes on at the one in its place', async () => {
	const { page, problems, close } = await app.open('/search/results?q=cups&type=pins', { seed: seed() });
	await page.locator('[data-pin]').nth(4).waitFor();
	const ids = () => page.locator('[data-pin]').evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.pin));
	const before = await ids();
	await page.getByRole('button', { name: /^Actions for/ }).nth(1).focus();
	await page.keyboard.press('Enter');
	await page.getByRole('dialog').getByRole('button', { name: 'Hide this picture' }).focus();
	await page.keyboard.press('Enter');
	await expect.poll(ids).not.toContain(before[1]);
	await expect.poll(() => page.evaluate(() => document.activeElement!.closest<HTMLElement>('[data-pin]')?.dataset.pin)).toBe(before[2]);
	expect(problems).toEqual([]);
	await close();
});

test('following from a picture leaves Home where it was and offers the new pictures there', async () => {
	const { page, problems, close } = await app.open('/search', { seed: seed({ follows: [topic('ceramics')], pins: pins(40) }) });
	await drawnAnswers(page);
	await visit(page, '/');
	await page.locator('main li').first().waitFor();
	await page.evaluate(() => scrollTo(0, 1500));
	await page.waitForTimeout(1000);
	if (await page.getByRole('button', { name: NEW }).count()) await page.getByRole('button', { name: NEW }).click();
	await page.evaluate(() => scrollTo(0, 1500));
	await page.waitForTimeout(500);
	const seen = () => page.locator('main [data-pin]').evaluateAll((all) =>
		all.flatMap((e) => { const { top, bottom } = e.getBoundingClientRect(); return bottom > 0 && top < innerHeight ? [e.getAttribute('data-pin')] : []; }).sort());
	const before = await seen();
	await visit(page, '/person/birch');
	await page.getByRole('button', { name: /^Follow / }).click();
	await page.getByRole('button', { name: /^Following / }).waitFor();
	await page.getByRole('button', { name: 'Go back' }).click();
	const offered = page.getByRole('button', { name: NEW });
	await offered.waitFor();
	expect(await page.evaluate(() => scrollY)).toBe(1500);
	expect(await seen()).toEqual(before);
	expect(await offered.boundingBox()).toMatchObject({ y: 8 });
	await offered.click();
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

test('after a failed refresh, following something or opening a picture leaves Home where it was', async () => {
	const { page, problems, close } = await app.open('/search', { seed: seed({ follows: [topic('ceramics')], pins: pins(40) }) });
	await drawnAnswers(page);
	await visit(page, '/');
	await page.locator('main li').first().waitFor();
	await page.waitForTimeout(800);
	await page.evaluate(() => (window.__pinfold.router.failWith = 'OFFLINE'));
	await page.getByRole('button', { name: 'Refresh pictures' }).click();
	await page.getByText('No connection. Showing what is on this phone.').first().waitFor();
	await page.evaluate(() => (window.__pinfold.router.failWith = null));
	await page.evaluate(() => scrollTo(0, 1200));
	await page.waitForTimeout(400);
	const place = () => page.locator('main [data-pin]').evaluateAll((all) =>
		all.flatMap((e) => { const { top, bottom } = e.getBoundingClientRect(); return bottom > 0 && top < innerHeight ? [`${e.getAttribute('data-pin')} ${Math.round(top)}`] : []; }).sort());
	const before = await place();
	expect(before.length).toBeGreaterThan(2);
	await visit(page, '/person/birch');
	await page.getByRole('button', { name: /^Follow / }).click();
	await page.getByRole('button', { name: /^Following / }).waitFor();
	await page.getByRole('button', { name: 'Go back' }).click();
	await page.getByRole('button', { name: NEW }).waitFor();
	await page.waitForTimeout(300);
	expect(await place()).toEqual(before);
	expect(await page.getByText('No connection. Showing').count()).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

test('when the connection comes back after a failed refresh, nobody loses the pictures they are at', async () => {
	const { page, problems, close } = await app.open('/search', { seed: seed({ follows: [topic('ceramics')], pins: pins(40) }) });
	await drawnAnswers(page);
	await visit(page, '/');
	await page.locator('main li').first().waitFor();
	await page.waitForTimeout(800);
	await page.evaluate(() => (window.__pinfold.router.failWith = 'OFFLINE'));
	await page.getByRole('button', { name: 'Refresh pictures' }).click();
	await page.getByText('No connection. Showing what is on this phone.').first().waitFor();
	await page.evaluate(() => scrollTo(0, 1200));
	await page.waitForTimeout(400);
	const place = () => page.evaluate(() => {
		const shown = [...document.querySelectorAll('main [data-pin]')].filter((e) => {
			const { top, bottom } = e.getBoundingClientRect();
			return bottom > 0 && top < innerHeight;
		});
		return [scrollY, ...shown.map((e) => e.getAttribute('data-pin')).sort()];
	});
	const before = await place();
	expect(before.length).toBeGreaterThan(3);
	await page.evaluate(() => {
		window.__pinfold.router.failWith = null;
		dispatchEvent(new Event('online'));
	});
	await page.waitForTimeout(800);
	expect(await place()).toEqual(before);
	expect(problems).toEqual([]);
	await close();
});

test('the list of what is followed shows the order that is kept', async () => {
	const { page, problems, close } = await app.open('/settings/following', { seed: seed({ follows: ['ceramics', 'travel', 'recipes', 'nails'].map(topic) }) });
	const names = () => page.locator('main .title').allInnerTexts();
	const press = async (name: string) => {
		await page.getByRole('button', { name, exact: true }).first().click();
		await page.waitForTimeout(200);
	};
	const reopen = async () => {
		await page.waitForTimeout(200);
		await visit(page, '/search');
		await visit(page, '/settings/following');
	};
	const all = ['Ceramics', 'Travel', 'Recipes', 'Nails'];
	for (const name of ['Ceramics', 'Travel', 'Recipes']) await press(`Unfollow ${name}`);
	await press('Follow Travel');
	expect(await names()).toEqual(all);
	await press('Undo');
	expect(await names()).toEqual(all);
	await reopen();
	expect(await names()).toEqual(all);

	// Undo after coming back goes to the old place, following again after that to the top.
	await press('Unfollow Recipes');
	await reopen();
	expect(await names()).toEqual(['Ceramics', 'Travel', 'Nails']);
	await press('Undo');
	expect(await names()).toEqual(all);
	await press('Unfollow Nails');
	await reopen();
	await press('Follow Nails');
	const now = ['Nails', 'Ceramics', 'Travel', 'Recipes'];
	expect(await names()).toEqual(now);
	await reopen();
	expect(await names()).toEqual(now);
	expect(problems).toEqual([]);
	await close();
});

test('a slow answer about a name does not mark other words, and following ends as promised after the page was left', async () => {
	const { page, problems, close } = await app.open('/settings/following', { seed: seed({ follows: [topic('linen')] }) });
	const field = page.getByLabel('Topic, @name or Pinterest link');
	await page.evaluate(() => Object.assign(window.__pinfold.router, { delayMs: 800, reply: { status: 404, body: '{"resource_response":{"error":{"http_status":404,"code":40}}}' } }));
	await field.fill('@nobodyhere');
	await field.press('Enter');
	await field.fill('gardens');
	await page.locator('.toast').getByText('There is no @nobodyhere on Pinterest.').waitFor();
	expect(await page.locator('main [role=alert]').count()).toBe(0);
	expect(await field.inputValue()).toBe('gardens');

	await page.evaluate(() => (window.__pinfold.router.reply = null));
	await field.fill('@mara');
	await field.press('Enter');
	await visit(page, '/search');
	await page.locator('.toast').getByText(/^New pictures from .* will show up on Home$/).waitFor();
	await visit(page, '/settings/following');
	expect(await page.locator('main .title').count()).toBe(2);
	expect(problems).toEqual([]);
	await close();
});

test('after the app was closed new pictures take the place of the old ones, unless somebody is already busy with them', async () => {
	const open = () => app.open('/search', { seed: seed({ follows: [topic('ceramics')], pins: pins(12), age: 60_000 }) });
	const old = (page: Page) => page.locator('main [data-pin="700000"]');
	const quiet = await open();
	await visit(quiet.page, '/');
	await expect.poll(() => old(quiet.page).count()).toBe(0);
	await quiet.page.locator('main li').first().waitFor();
	expect(await quiet.page.getByRole('button', { name: NEW }).count()).toBe(0);
	expect(quiet.problems).toEqual([]);
	await quiet.close();

	const busy = await open();
	await busy.page.evaluate(() => (window.__pinfold.router.delayMs = 1200));
	await visit(busy.page, '/');
	await old(busy.page).waitFor();
	await busy.page.mouse.move(200, 500);
	await busy.page.mouse.wheel(0, 200);
	await busy.page.getByRole('button', { name: NEW }).waitFor();
	expect(await old(busy.page).count()).toBe(1);
	await busy.close();
});

test('old pictures stay until the user asks for the new ones, also when the connection is gone', async () => {
	const { page, problems, close } = await app.open('/search', { seed: seed({ follows: [topic('ceramics')], pins: pins(12), age: 7 * 3_600_000 }) });
	await page.locator('main h1').waitFor({ state: 'attached' });
	await page.evaluate(() => (window.__pinfold.router.failWith = 'OFFLINE'));
	await visit(page, '/');
	// Said once more at the end of the list when that is on the screen too.
	await page.getByText('No connection. Showing what is on this phone.').first().waitFor();
	expect(await page.locator('main li').count()).toBeGreaterThan(3);
	const again = page.getByRole('button', { name: 'Try again' }).first();
	await again.click();
	expect(await again.getAttribute('aria-busy')).toBe('true');
	await expect.poll(() => again.getAttribute('aria-busy')).toBeNull();
	await page.evaluate(() => (window.__pinfold.router.failWith = null));
	const before = await page.locator('main li a').first().getAttribute('href');
	await page.getByRole('button', { name: 'Try again' }).first().click();
	const news = page.getByRole('button', { name: NEW });
	await news.waitFor();
	expect(await page.locator('main li a').first().getAttribute('href')).toBe(before);
	await news.click();
	await expect.poll(() => page.locator('main li a').first().getAttribute('href')).not.toBe(before);
	expect(problems).toEqual([]);
	await close();
});

test('without a connection and without old pictures, Try again shows that it is working', async () => {
	const { page, close } = await app.open('/search', { seed: seed({ follows: [topic('ceramics')] }) });
	await page.evaluate(() => (window.__pinfold.router.failWith = 'OFFLINE'));
	await visit(page, '/');
	await page.getByRole('button', { name: 'Try again' }).waitFor();
	const working = await page.evaluate(async () => {
		const failed = () => document.querySelector('main [role=alert]') !== null;
		const frame = () => new Promise(requestAnimationFrame);
		const start = performance.now();
		document.querySelector<HTMLElement>('main [role=alert] button')!.click();
		while (failed()) await frame();
		while (!failed()) await frame();
		return performance.now() - start;
	});
	expect(working).toBeGreaterThan(500);
	await close();
});

test('new pictures after Try again show at once, but take nobody away from another tab or page', async () => {
	for (const go of ['stay', 'tab', 'page']) {
		const { page, close } = await app.open('/search', { seed: seed({ follows: [topic('ceramics'), topic('linen')], pins: pins(30) }) });
		await page.route(/\/_pf\//, (r) => r.fulfill({ status: 504, body: '' }));
		await page.evaluate(() => (window.__pinfold.router.failWith = 'OFFLINE'));
		await visit(page, '/');
		await page.locator('main [role=alert]').waitFor();
		await page.evaluate(() => Object.assign(window.__pinfold.router, { failWith: null, delayMs: 1500 }));
		await page.getByRole('button', { name: 'Try again' }).click();
		const news = page.getByRole('button', { name: NEW });
		if (go === 'stay') {
			await page.locator('main li').first().waitFor();
			expect(await page.locator('main [data-pin="700000"]').count()).toBe(0);
			expect(await news.count()).toBe(0);
		} else if (go === 'tab') {
			await page.getByRole('tab', { name: 'ceramics' }).click();
			await page.waitForTimeout(3500);
			expect(await page.getByRole('tab', { name: 'ceramics' }).getAttribute('aria-selected')).toBe('true');
			await page.getByRole('tab', { name: 'All' }).click();
			await news.waitFor();
		} else {
			await visit(page, '/settings/privacy');
			await page.getByRole('heading', { name: 'Privacy' }).first().waitFor();
			await page.evaluate(() => scrollTo(0, 200));
			await page.waitForTimeout(3500);
			expect(await page.evaluate(() => scrollY)).toBe(200);
		}
		await close();
	}
});

test('one source that fails is named, and the others are shown', async () => {
	const { page, close } = await app.open('/search', { seed: seed({ follows: [topic('ceramics'), topic('gif'), topic('linen')] }) });
	await page.evaluate(() => {
		window.__pinfold.router.handler = ({ url }) => (decodeURIComponent(url.search).includes('"query":"linen"') ? 'TIMEOUT' : null);
	});
	await visit(page, '/');
	const failed = page.getByText("Linen didn't load.");
	await failed.waitFor();
	expect(await page.locator('main li').count()).toBeGreaterThan(3);
	await page.getByRole('link', { name: 'Edit' }).click();
	await page.locator('.row', { hasText: 'Linen' }).getByText('This is taking too long.').waitFor();
	await page.getByRole('button', { name: 'Go back' }).click();
	await failed.waitFor();
	await page.evaluate(() => (window.__pinfold.router.handler = null));
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect.poll(() => failed.count()).toBe(0);

	// Asking again does not help here, so the list is offered, where it can be unfollowed.
	await page.evaluate(() => {
		window.__pinfold.router.handler = ({ url }) =>
			decodeURIComponent(url.search).includes('"query":"linen"') ? { status: 404, body: '{"resource_response":{"error":{"code":40}}}' } : null;
	});
	await page.getByRole('button', { name: 'Refresh pictures' }).click();
	await failed.waitFor();
	await page.getByRole('link', { name: 'Show' }).click();
	await page.getByText('This is no longer on Pinterest.').waitFor();
	await close();
});

test('coming back to Home finds the same place', async () => {
	const { page, close } = await app.open('/search', { seed: seed({ follows: [topic('ceramics')], pins: pins(40) }) });
	await drawnAnswers(page);
	await visit(page, '/');
	await page.locator('main li').first().waitFor();
	await page.evaluate(() => scrollTo(0, 1500));
	await page.waitForTimeout(1000);
	const n = (await requests(page)).length;
	await visit(page, '/settings');
	await page.goBack();
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(1500);
	expect((await requests(page)).length).toBe(n);
	await close();
});

const FAILURES: [string, { code?: RouterCode; reply?: CannedReply }, RegExp][] = [
	['offline', { code: 'OFFLINE' }, /No connection/],
	['route-down', { code: 'ROUTE_DOWN' }, /Pinterest can't be reached/],
	['route-blocked', { code: 'BLOCKED' }, /Pictures are paused/],
	['not-on-route', { code: 'NOT_ON_ROUTE' }, /This doesn't work with an instance/],
	['refused', { reply: { status: 200, body: '<html>Checking your browser</html>' } }, /isn't answering right now/],
	['not-found', { reply: { status: 404, body: '{"resource_response":{"error":{"http_status":404,"code":40}}}' } }, /no longer on Pinterest/],
	['unreadable', { reply: { status: 200, body: '{"resource_response":{"data":{"other":[]}}}' } }, /couldn't read what Pinterest sent/],
	['timeout', { code: 'TIMEOUT' }, /taking too long/],
	['cancelled', { code: 'CANCELLED' }, /Stopped/]
];
test.each(FAILURES)('%s is named on Home and for every kind of result, never as "nothing found"', async (_, { code, reply }, text) => {
	const { page, problems, close } = await app.open('/search', { seed: seed() });
	await page.evaluate(({ code, reply }) => {
		window.__pinfold.router.failWith = code ?? null;
		window.__pinfold.router.reply = reply ?? null;
	}, { code, reply });
	for (const path of ['/', ...['pins', 'videos', 'boards', 'people'].map((t) => `/search/results?q=cups&type=${t}`)]) {
		await visit(page, path);
		const alert = page.locator('main [role=alert]');
		await alert.waitFor();
		expect(await alert.innerText(), path).toMatch(text);
		expect(await main(page).innerText()).not.toMatch(/Nothing for|No videos|No boards for|Nobody|No pictures here/);
	}
	expect(problems).toEqual([]);
	await close();
});

test('with an instance on, a search has pictures and offers nothing else, also where boards were asked for before', async () => {
	const { page, problems, close } = await app.open('/search/results?q=cups&type=boards', { seed: seed({ route: THROUGH }) });
	await page.locator('main li').first().waitFor();
	expect(await page.getByRole('tab').count()).toBe(0);
	expect(await page.getByText(/work with an instance/).count()).toBe(0);
	await page.getByRole('button', { name: /^Follow cups$/i }).waitFor();
	expect((await requests(page)).every((u) => u.startsWith('https://pics.example.org/'))).toBe(true);
	expect(problems).toEqual([]);
	await close();
});

test('nothing found is said only for a valid empty answer, with shorter searches', async () => {
	const { page, close } = await app.open('/search/results?q=nothing', { seed: seed() });
	await page.getByText('Nothing for “nothing”.').waitFor();
	await page.evaluate(() => {
		window.__pinfold.router.handler = ({ url }) =>
			decodeURIComponent(url.search).includes('"query":"blue cup handle"')
				? { status: 200, body: '{"resource_response":{"data":{"results":[]}}}' }
				: null;
	});
	await visit(page, '/search/results?q=blue%20cup%20handle&type=pins');
	await page.getByRole('button', { name: 'cup handle', exact: true }).click();
	await page.locator('main li').first().waitFor();
	expect(await page.locator('h1').innerText()).toBe('cup handle');
	await close();
});

test('typing, results, kinds, and back to the same place', async () => {
	const { page, problems, close } = await app.open('/search', { seed: seed({ settings: { recentSearches: true } }) });
	await drawnAnswers(page);
	await field(page).fill('cera');
	expect(await requests(page)).toEqual([]);
	await main(page).getByRole('button', { name: 'ceramics', exact: true }).click();
	await page.locator('main li').first().waitFor();
	await page.evaluate(() => scrollTo(0, 1800));
	await page.waitForTimeout(1500);
	const { y, n } = await page.evaluate(() => ({ y: scrollY, n: window.__pinfold.router.requests.length }));
	await visit(page, '/settings');
	await page.goBack();
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(y);
	expect(await requests(page)).toHaveLength(n);

	await page.evaluate(() => scrollTo(0, 0));
	await page.getByRole('tab', { name: 'Boards' }).click();
	await page.getByRole('link', { name: /Glazes to try/ }).first().waitFor();
	await page.getByRole('tab', { name: 'People' }).click();
	await page.getByRole('link', { name: /@person1,/ }).waitFor();
	await expect.poll(async () => {
		await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
		return page.locator('main li').count();
	}, { timeout: 10_000 }).toBe(80);
	await page.goBack();
	await page.waitForURL('**/search');
	await main(page).getByRole('button', { name: 'ceramics', exact: true }).waitFor();
	expect(problems).toEqual([]);
	await close();
});

test('"No thanks" to online suggestions is remembered, and nothing is sent while typing', async () => {
	const { page, problems, close } = await app.open('/search', { seed: seed() });
	await field(page).fill('cera');
	await page.getByRole('button', { name: 'No thanks' }).click();
	await expect.poll(() => page.evaluate(() => window.__pinfold.store.dump().setting.suggestionsDeclined)).toBe('true');
	await field(page).fill('ceram');
	await main(page).getByRole('button', { name: 'ceramics', exact: true }).waitFor();
	expect(await page.getByRole('button', { name: 'No thanks' }).count()).toBe(0);
	expect((await requests(page)).filter((url) => /Typeahead/.test(url))).toEqual([]);
	expect(problems).toEqual([]);
	await close();
});

/** Every search answers with these pages, the last one again and again. */
const pagesOf = (page: Page, pages: object[][], end: boolean) =>
	page.evaluate(({ pages, end }) => {
		window.__pinfold.router.handler = ({ url }) => {
			if (!url.pathname.includes('BaseSearchResource')) return null;
			const n = Number(JSON.parse(url.searchParams.get('data')!).options.bookmarks[0] || 0);
			const response = { data: { results: pages[Math.min(n, pages.length - 1)] }, bookmark: end && n >= pages.length - 1 ? '-end-' : String(n + 1) };
			return { status: 200, body: JSON.stringify({ resource_response: response }) };
		};
	}, { pages, end });
const ai = { digital_media_source_type: 16 };

test('AI pictures are left out; a page full of them loads on by itself', async () => {
	const { page, problems, close } = await app.open('/search', { seed: seed() });
	await drawnPictures(page);
	const aiPage = (from: number) => Array.from({ length: 10 }, (_, i) => rawPin(from + i, ai));
	await pagesOf(page, [aiPage(0), [...aiPage(10), rawPin(30)], aiPage(40), [rawPin(50), rawPin(51), rawPin(52), rawPin(53)]], true);
	await visit(page, '/search/results?q=cups&type=pins');
	await expect.poll(() => page.locator('main li').count(), { timeout: 8000 }).toBe(5);
	expect(problems).toEqual([]);
	await close();
});

test('only AI pictures found: said as it is, never as "nothing", with a way to show them', async () => {
	const { page, problems, close } = await app.open('/search', { seed: seed() });
	await drawnPictures(page);
	await pagesOf(page, [[rawPin(1, ai), rawPin(2, ai), rawPin(3, ai)]], true);
	await visit(page, '/search/results?q=cups&type=pins');
	await page.getByText('There are 3 AI pictures here, and those are turned off.').waitFor();
	expect(await main(page).innerText()).not.toMatch(/Nothing for|fewer words|another word/);
	// The same after coming back.
	await visit(page, '/settings');
	await page.goBack();
	await page.getByRole('button', { name: 'Show AI pictures' }).click();
	await expect.poll(() => page.locator('main li').count()).toBe(3);
	expect(await page.evaluate(() => window.__pinfold.store.dump().setting.hideAi)).toBe('false');
	expect(problems).toEqual([]);
	await close();
});

test('an endless run of AI pictures stops, and can go on', async () => {
	const { page, close } = await app.open('/search', { seed: seed() });
	await drawnPictures(page);
	const pages = [0, 1, 2].map((p) => [rawPin(p * 2, ai), rawPin(p * 2 + 1, ai)]);
	await pagesOf(page, [...pages, [rawPin(20)]], true);
	await visit(page, '/search/results?q=cups&type=pins');
	await page.getByText('There are 6 AI pictures here').waitFor();
	expect(await requests(page)).toHaveLength(3);
	await page.getByRole('button', { name: 'Keep looking' }).click();
	await expect.poll(() => page.locator('main li').count(), { timeout: 8000 }).toBe(1);
	await close();
});

test('searches are kept from the start, on the phone, and the topics are drawn', async () => {
	const { page, close } = await app.open('/search', { seed: seed() });
	await expect.poll(() => main(page).locator('li svg').count()).toBe(12);
	await field(page).fill('linen');
	await field(page).press('Enter');
	await page.waitForURL('**/search/results**');
	await visit(page, '/search');
	await page.getByRole('heading', { name: 'Recent' }).waitFor();
	await close();
});

test('two quick moves end on the screen of the last one', async () => {
	const { page, close } = await app.open('/search', { seed: seed() });
	for (let i = 0; i < 8; i++) {
		await field(page).fill(`linen ${i}`);
		await field(page).press('Enter');
		await page.waitForURL('**/search/results**');
		await visit(page, '/search');
		await main(page).and(page.locator('[data-screen=search]')).waitFor({ timeout: 3000 });
		expect(await field(page).inputValue()).toBe('');
	}
	await close();
});

test('the field leaves on the way down and comes back on the way up; Search goes to the top, then to an empty field', async () => {
	const { page, close } = await app.open('/search', { seed: seed() });
	await drawnAnswers(page);
	await visit(page, '/search/results?q=cups&type=pins');
	await page.locator('main li').first().waitFor();
	const top = () => field(page).evaluate((f) => f.getBoundingClientRect().bottom);
	await page.mouse.move(180, 400);
	for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 300);
	await expect.poll(top).toBeLessThan(0);
	await page.mouse.wheel(0, -120);
	await expect.poll(top).toBeGreaterThan(0);
	const tab = page.getByRole('navigation').getByRole('button', { name: 'Search' });
	await tab.click();
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
	expect(new URL(page.url()).pathname).toBe('/search/results');
	await tab.click();
	await page.waitForURL('**/search');
	await expect.poll(() => field(page).inputValue()).toBe('');
	await close();
});

test('an instance that is down: Home says why the pictures stay empty', async () => {
	const { page, close } = await app.open('/search', {
		seed: seed({ follows: [topic('ceramics')], pins: pins(24), route: { config: { mode: 'instance', base: 'https://pics.example.org', images: 'query' } } })
	});
	await page.route('**/_pf/**', (r) => r.fulfill({ status: 502, body: '' }));
	await page.evaluate(() => (window.__pinfold.router.failWith = 'ROUTE_DOWN'));
	await visit(page, '/');
	await page.getByText("The instance isn't answering.").waitFor();
	await page.getByRole('link', { name: 'Instance settings' }).waitFor();
	expect(await page.locator('main li').count()).toBe(0);
	// Asking again gets the same answer, not a wall of grey tiles.
	await page.getByRole('button', { name: 'Refresh pictures' }).click();
	await page.waitForTimeout(500);
	await page.getByRole('link', { name: 'Instance settings' }).waitFor();
	expect(await page.locator('main li').count()).toBe(0);
	await close();
});

const THROUGH = { config: { mode: 'instance', base: 'https://pics.example.org', images: 'query' } } as const;
const line = (page: Page) => page.locator('main a[href="/settings/instance"]').first();

test('an instance that sends no pictures: one line says it and tries all of them again', async () => {
	const { page, problems, close } = await app.open('/search', { seed: seed({ follows: [topic('ceramics')], pins: pins(24), route: THROUGH }) });
	let broken = true;
	await drawnPictures(page);
	await page.route('**/_pf/**', (r) => (broken ? r.fulfill({ status: 502, body: '' }) : r.fallback()));
	await visit(page, '/');
	expect(await line(page).innerText()).toBe('Pictures from pics.example.org');
	await expect.poll(() => line(page).innerText(), { timeout: 10_000 }).toBe("Pictures from pics.example.org aren't loading");
	await expect.poll(() => page.getByText('Tap to retry').count()).toBe(0);
	const again = page.getByRole('button', { name: 'Try again' });
	expect(await again.count()).toBe(1);
	// Further down the boxes are just as empty.
	await page.mouse.move(180, 400);
	await page.mouse.wheel(0, 700);
	await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
	const box = (await line(page).boundingBox())!;
	expect(box.y).toBeGreaterThanOrEqual(0);
	expect(box.y).toBeLessThan(20);
	await expect.poll(() => again.getAttribute('aria-busy'), { timeout: 10_000 }).toBeNull();
	broken = false;
	await again.click();
	await page.locator('main li img.shown').nth(3).waitFor();
	await expect.poll(() => line(page).innerText()).toBe('Pictures from pics.example.org');
	expect(await again.count()).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

test('a few pictures that never load are no fault of the instance, and keep their own button', async () => {
	const { page, close } = await app.open('/search', { seed: seed({ route: THROUGH }) });
	await page.evaluate(() => {
		const all = Array.from({ length: 30 }, (_, i) => `<img src="https://i.pinimg.com/736x/aa/bb/cc/${String(i).padStart(32, 'a')}.jpg" width="600" height="600">`);
		window.__pinfold.router.reply = { status: 200, contentType: 'text/html', body: `<form action="search.php"></form>${all.join('')}` };
	});
	await page.route(/a\d?[05]\.jpg/, (r) => r.fulfill({ status: 502, body: '' }));
	await visit(page, '/search/results?q=cups');
	await expect.poll(() => page.getByText('Tap to retry').count(), { timeout: 10_000 }).toBeGreaterThan(2);
	expect(await line(page).innerText()).toBe('Pictures from pics.example.org');
	// One after another by hand, while nothing else comes.
	for (const box of await page.getByText('Tap to retry').all()) await box.click({ timeout: 2000 }).catch(() => {});
	await page.waitForTimeout(5000);
	expect(await line(page).innerText()).toBe('Pictures from pics.example.org');
	await line(page).click();
	await page.locator('.one.used').getByText('Working', { exact: true }).waitFor();
	await close();
});

test.each(['/', '/search/results?q=cups', '/pin/23292123068924021', '/board/alder/spring-table'])('%s: pictures that come late at the end move nothing, and no more are asked for by themselves', async (path) => {
	const { page, close } = await app.open(path, { seed: seed() });
	await page.locator('main [data-pin]').first().waitFor();
	await page.waitForTimeout(800);
	await page.evaluate(() => {
		window.__pinfold.router.delayMs = 700;
		scrollTo(0, 1e6);
	});
	await page.waitForTimeout(200);
	const now = () => page.evaluate(() => ({ top: scrollY, height: document.documentElement.scrollHeight }));
	const before = await now();
	await page.waitForTimeout(3500);
	const after = await now();
	expect(after.top).toBe(before.top);
	expect(after.height).toBeGreaterThan(before.height);
	const sent = (await requests(page)).length;
	await page.waitForTimeout(2500);
	expect(await requests(page)).toHaveLength(sent);
	await close();
});

test('while nothing comes, scrolling on Home sends no new searches', async () => {
	const { page, close } = await app.open('/search', {
		seed: seed({ follows: ['a', 'b', 'c', 'd', 'e'].map(topic), pins: pins(200), route: THROUGH })
	});
	await page.route('**/_pf/**', (r) => r.fulfill({ status: 502, body: '' }));
	await page.evaluate(() => (window.__pinfold.router.reply = { status: 429, body: '' }));
	await visit(page, '/');
	await page.getByText("The instance isn't answering right now.").waitFor();
	await page.waitForTimeout(5000);
	await page.mouse.move(180, 400);
	for (let i = 0; i < 3; i++) {
		await page.mouse.wheel(0, 3500);
		await page.waitForTimeout(5000);
	}
	expect(await requests(page)).toHaveLength(5);
	await close();
});

test('with an instance, boxes are pale while they wait, and after 8 seconds it is said that it is slow', async () => {
	const { page, close } = await app.open('/search', { seed: seed({ route: THROUGH }) });
	let go = () => {};
	const held = new Promise<void>((done) => (go = done));
	await page.route('**/_pf/**', async (r) => {
		await held;
		await r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"/>' }).catch(() => {});
	});
	await visit(page, '/search/results?q=cups');
	const waiting = page.locator('main li .picture.pf-pulse');
	await waiting.first().waitFor();
	expect(await waiting.first().evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(232, 236, 230)');
	await page.waitForTimeout(5000);
	expect(await line(page).innerText()).toBe('Pictures from pics.example.org');
	await page.getByText('Pictures from pics.example.org are slow').waitFor({ timeout: 6000 });
	expect(await page.getByRole('button', { name: 'Try again' }).count()).toBe(0);
	go();
	await expect.poll(() => line(page).innerText()).toBe('Pictures from pics.example.org');
	await expect.poll(() => waiting.count()).toBe(0);
	await close();
});

test('an instance that answers with an error: Try again works after a few seconds', async () => {
	const { page, close } = await app.open('/search', { seed: seed({ route: THROUGH }) });
	await page.evaluate(() => (window.__pinfold.router.reply = { status: 502, body: '' }));
	await visit(page, '/search/results?q=cups');
	await page.getByRole('button', { name: /^Try again in [1-5] s$/ }).waitFor();
	expect(await requests(page)).toEqual(Array(2).fill('https://pics.example.org/search.php?q=cups'));
	await page.evaluate(() => (window.__pinfold.router.reply = null));
	await page.getByRole('button', { name: 'Try again', exact: true }).click({ timeout: 8000 });
	await page.locator('main li').first().waitFor();
	await close();
});

test('changing the words in the results shows suggestions, and Go back returns to the results', async () => {
	const { page, close } = await app.open('/search/results?q=cups', { seed: seed() });
	await page.locator('main li').first().waitFor();
	await field(page).fill('cera');
	await page.getByRole('heading', { name: 'Suggestions' }).waitFor();
	await page.getByRole('button', { name: 'Go back' }).click();
	await page.locator('main li').first().waitFor();
	expect(await field(page).inputValue()).toBe('cups');
	await field(page).fill('linen shirts');
	await field(page).press('Enter');
	await expect.poll(() => page.locator('h1').innerText()).toBe('linen shirts');
	await close();
});

test('recent searches: holding one does nothing special, one can be removed, all cleared and brought back', async () => {
	const { page, context, close } = await app.open('/search', {
		seed: seed({ settings: { recentSearches: true }, recent: ['small garden paths', 'film posters 1970s', 'linen shirts'] })
	});
	const row = page.getByRole('button', { name: 'film posters 1970s', exact: true });
	await row.waitFor();
	await page.getByRole('button', { name: 'Remove small garden paths' }).click();
	await expect.poll(() => page.getByText('small garden paths').count()).toBe(0);
	await page.getByRole('button', { name: 'Clear', exact: true }).click();
	await expect.poll(() => row.count()).toBe(0);
	await page.getByRole('button', { name: 'Undo' }).click();
	await row.waitFor();
	expect(await page.locator('section').first().getByRole('button', { name: /^Remove/ }).count()).toBe(2);

	const b = (await row.boundingBox())!;
	const at = { x: b.x + 40, y: b.y + b.height / 2 };
	const touch = await context.newCDPSession(page);
	await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
	await page.waitForTimeout(700);
	await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await page.waitForTimeout(100);
	if (new URL(page.url()).pathname === '/search') await page.touchscreen.tap(at.x, at.y);
	await page.waitForURL('**/search/results?q=film%20posters%201970s&type=pins');
	await close();
});

test('Undo after clearing the searches says when it failed, and can be tried again', async () => {
	const { page, close } = await app.open('/search', { seed: seed({ settings: { recentSearches: true }, recent: ['film posters 1970s', 'linen shirts'] }) });
	const row = page.getByRole('button', { name: 'film posters 1970s', exact: true });
	await page.getByRole('button', { name: 'Clear', exact: true }).click();
	const undo = page.getByRole('button', { name: 'Undo' });
	await undo.waitFor();
	await page.evaluate(() => (window.__pinfold.store.failWrites = 'STORAGE_FULL'));
	await undo.click();
	const again = page.getByRole('button', { name: 'Try again' });
	await again.waitFor();
	expect(await row.count()).toBe(0);
	await page.evaluate(() => (window.__pinfold.store.failWrites = null));
	await again.click();
	await row.waitFor();
	expect(await page.getByRole('button', { name: /^Remove/ }).count()).toBe(2);
	await close();
});

test('online suggestions that could not be turned off again: that is said, and trying again works', async () => {
	const { page, close } = await app.open('/search', { seed: seed() });
	await field(page).fill('cottage');
	await page.getByRole('button', { name: 'Turn on' }).click();
	const off = page.getByRole('button', { name: 'Turn off' });
	await off.waitFor();
	await expect.poll(async () => (await requests(page)).length).toBe(1);
	await page.evaluate(() => (window.__pinfold.store.failWrites = 'STORAGE_ERROR'));
	await off.click();
	const again = page.getByRole('button', { name: 'Try again' });
	await again.waitFor();
	await page.evaluate(() => (window.__pinfold.store.failWrites = null));
	await again.click();
	await again.waitFor({ state: 'detached' });
	await field(page).fill('oak secret');
	await page.waitForTimeout(700);
	expect(await requests(page)).toHaveLength(1);
	await close();
});

test('unfinished words go to Pinterest only after the user turned that on', async () => {
	const { page, close } = await app.open('/search', { seed: seed() });
	await field(page).fill('cottage');
	await page.waitForTimeout(500);
	expect(await requests(page)).toEqual([]);
	await page.getByRole('button', { name: 'Turn on' }).click();
	await expect.poll(async () => (await requests(page)).length).toBe(1);
	await expect.poll(() => page.locator('main .row').count()).toBeGreaterThan(1);
	await field(page).fill('https://example.com/private');
	await page.waitForTimeout(500);
	expect(await requests(page)).toHaveLength(1);
	await close();
});

test('a pasted link becomes one row and is not searched', async () => {
	const { page, close } = await app.open('/search', { seed: seed() });
	await field(page).fill('https://pin.it/abc123');
	await page.getByRole('button', { name: /^Open this link/ }).waitFor();
	expect(await requests(page)).toEqual([]);
	await field(page).press('Enter');
	await page.waitForURL('**/pin/23292123068924021');
	expect(await requests(page)).toContain('https://pin.it/abc123');
	await visit(page, '/search');
	await field(page).fill('https://www.pinterest.com/ann/nice-things/');
	await field(page).press('Enter');
	await page.waitForURL('**/board/ann/nice-things');
	await close();
});

test('following a search is kept, a failed save is told, and Undo takes unfollowing back', async () => {
	const { page, close } = await app.open('/search/results?q=ceramic%20vases', { seed: seed() });
	await page.getByText('Follow ceramic vases to see it on Home').waitFor();
	await page.evaluate(() => (window.__pinfold.store.failWrites = 'STORAGE_FULL'));
	const follow = page.getByRole('button', { name: 'Follow Ceramic vases' });
	const following = page.getByRole('button', { name: 'Following Ceramic vases' });
	await follow.click();
	await page.getByText("Not saved. The phone's storage is full.").waitFor();
	expect(await following.count()).toBe(0);
	await page.evaluate(() => (window.__pinfold.store.failWrites = null));
	await follow.click();
	await following.waitFor();
	await page.getByText('Ceramic vases is on your Home').waitFor();
	await following.click();
	await page.getByText('No longer following Ceramic vases').waitFor();
	await page.getByRole('button', { name: 'Undo' }).click();
	await following.waitFor();
	await page.getByRole('tab', { name: 'People' }).click();
	await expect.poll(() => following.count()).toBe(0);
	await visit(page, '/');
	expect(await page.getByRole('tab').allInnerTexts()).toEqual(['All', 'Ceramic vases']);
	await close();
});

const FOLLOWS = ['gardens', 'film posters', 'ceramics', 'linen'].map(topic);
const RECENT = ['small garden paths', 'film posters 1970s', 'linen shirts'];
type Look = { path: string; seed: ReturnType<typeof seed>; then?: (o: OpenApp) => Promise<unknown> };
const looks = (settings: object): Record<string, Look> => {
	const s = (o: Parameters<typeof seed>[0] = {}) => seed({ ...o, settings });
	return {
		home: { path: '/', seed: s({ follows: FOLLOWS, pins: pins(24), saved: [drawnPin(1)] }) },
		explore: { path: '/', seed: s({ pins: pins(24, 30), age: 7 * 3_600_000 }), then: ({ page }) => expect.poll(() => page.locator('main [data-pin="700030"]').count()).toBe(0) },
		edit: {
			path: '/', seed: s({ follows: FOLLOWS.slice(0, 3), pins: pins(12) }),
			then: async ({ page }) => {
				await page.getByRole('link', { name: 'Edit' }).click();
				await page.getByRole('button', { name: 'Unfollow Gardens' }).click();
			}
		},
		waiting: {
			path: '/search', seed: s({ follows: FOLLOWS, pins: pins(24) }),
			then: async ({ page }) => {
				await page.evaluate(() => (window.__pinfold.router.delayMs = 1200));
				await visit(page, '/');
				await page.mouse.move(200, 500);
				await page.mouse.wheel(0, 300);
				await page.getByRole('button', { name: NEW }).waitFor();
			}
		},
		search: { path: '/search', seed: s({ recent: RECENT }) },
		typing: { path: '/search', seed: s({ recent: ['ceramic vases', 'ceramic mugs handmade'] }), then: ({ page }) => field(page).fill('cera') },
		link: { path: '/search', seed: s(), then: ({ page }) => field(page).fill('https://www.pinterest.com/alder/spring-table/') },
		...Object.fromEntries(['pins', 'boards', 'people'].map((type) => [type, {
			path: '/search', seed: s(),
			then: async ({ page }: OpenApp) => {
				await drawnAnswers(page);
				await visit(page, `/search/results?q=ceramic%20vases&type=${type}`);
				await page.locator('main li').first().waitFor();
			}
		}])),
		nothing: {
			path: '/search', seed: s(),
			then: async ({ page }) => {
				await page.evaluate(() => (window.__pinfold.router.reply = { status: 200, body: '{"resource_response":{"data":{"results":[]}}}' }));
				await visit(page, '/search/results?q=blue%20ceramic%20vase&type=pins');
				await page.getByText('Try fewer words').waitFor();
			}
		},
		unreadable: {
			path: '/search', seed: s(),
			then: async ({ page }) => {
				await page.evaluate(() => (window.__pinfold.router.reply = { status: 200, body: '{}' }));
				await visit(page, '/search/results?q=vase&type=pins');
				await page.getByRole('alert').waitFor();
			}
		},
		failed: {
			path: '/search', seed: s({ follows: FOLLOWS }),
			then: async ({ page }) => {
				await page.evaluate(() => {
					window.__pinfold.router.handler = ({ url }) => (decodeURIComponent(url.search).includes('"query":"linen"') ? 'TIMEOUT' : null);
				});
				await visit(page, '/');
				await page.getByText("Linen didn't load.").waitFor();
			}
		}
	};
};

test.each(['light', 'dark', 'black'].flatMap((theme) => [1, 2].map((textScale) => ({ theme, textScale }))))(
	'$theme at $textScale x text: axe, control sizes, nothing wider than the screen',
	async ({ theme, textScale }) => {
		const queue = Object.entries(looks({ theme, reduceMotion: true, recentSearches: true }));
		const found: string[] = [];
		const work = async () => {
			for (let next = queue.shift(); next; next = queue.shift()) {
				const [name, { path, seed, then }] = next;
				const opened = await app.open(path, { seed, textScale });
				const { page, problems, close } = opened;
				await page.evaluate((theme) => {
					document.documentElement.dataset.theme = theme;
					document.documentElement.dataset.motion = 'reduced';
				}, theme);
				await drawnPictures(page);
				await main(page).locator('*').first().waitFor();
				await then?.(opened);
				await page.waitForTimeout(400);
				if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}-${theme}-${textScale}.png`) });
				await page.evaluate(AXE);
				const bad = await page.evaluate(async () => {
					const axe = (window as unknown as { axe: { run(o: object): Promise<{ violations: { id: string; impact: string; nodes: { html: string }[] }[] }> } }).axe;
					const out = (await axe.run({ resultTypes: ['violations'] })).violations
						.filter((v) => ['serious', 'critical'].includes(v.impact))
						.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 160)).join(' | ')}`);
					for (const el of document.querySelectorAll('button, a, input')) {
						const { width, height } = el.getBoundingClientRect();
						if (el.closest('[inert]') || width === 0) continue;
						if (width < 47.5 || height < 47.5) out.push(`small ${Math.round(width)}x${Math.round(height)}: ${el.outerHTML.slice(0, 120)}`);
					}
					if (document.documentElement.scrollWidth > innerWidth) out.push(`page is ${document.documentElement.scrollWidth} wide`);
					return out;
				});
				found.push(...[...bad, ...problems].map((b) => `${name}: ${b}`));
				await close();
			}
		};
		await Promise.all([work(), work(), work()]);
		expect(found).toEqual([]);
	}
);
