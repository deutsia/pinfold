import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startHarness, type Harness, type OpenOptions } from '../harness/browser.ts';
import { seedOf } from '../library/seed.ts';
import { drawnPictures } from '../ui/art.ts';
import { BOARD_PAGES, enter, OWNER, steer } from './sample.ts';

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
/** Set PINFOLD_SHOTS to a folder to keep the pictures of every screen. */
const SHOTS = process.env.PINFOLD_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const PERSON = `/person/${OWNER}`;
const BOARD = `/board/${OWNER}/board-0`;

let app: Harness;
beforeAll(async () => {
	app = await startHarness();
});
afterAll(() => app?.close());

async function begin(options?: OpenOptions) {
	const opened = await app.open('/settings/about', options);
	await opened.page.locator('main').waitFor();
	await drawnPictures(opened.page);
	await steer(opened.page);
	return opened;
}
const fail = (page: Page, what: Record<string, unknown>) =>
	page.evaluate((w) => void Object.assign(window, { __fail: w }), what);
const asked = (page: Page, resource: string) =>
	page.evaluate((r) => window.__pinfold.router.requests.filter((q) => q.url.includes(`/${r}/`)).length, resource);
/** Without what the pin screen asks for. */
const total = (page: Page) =>
	page.evaluate(() => window.__pinfold.router.requests.filter((q) => !/\/(?:Pin|RelatedPinFeed)Resource\//.test(q.url)).length);
const y = (page: Page) => page.evaluate(() => Math.round(scrollY));
const bottom = (page: Page) => page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));

test('profile to board to its last pin, and back to the same place each time without a new request', async () => {
	const { page, problems, close } = await begin();
	await enter(page, PERSON);
	const tiles = page.locator('[data-board]');
	await expect.poll(() => tiles.count()).toBeGreaterThanOrEqual(12);
	await expect.poll(async () => {
		await bottom(page);
		return tiles.count();
	}).toBe(24);
	const link = page.getByRole('link', { name: /Letters 19/ });
	await link.scrollIntoViewIfNeeded();
	const personAt = await y(page);
	expect(personAt).toBeGreaterThan(300);
	await link.click();

	await page.getByRole('heading', { level: 1, name: 'Letters 19' }).waitFor();
	await page.getByText('704 pictures').waitFor();
	expect(await page.getByRole('heading', { level: 1, name: 'Letters 19' }).count()).toBe(1);
	expect(await y(page)).toBe(0);
	const last = 25 * BOARD_PAGES;
	await expect.poll(async () => {
		await bottom(page);
		return page.locator(`li[aria-posinset="${last}"]`).count();
	}, { timeout: 15_000 }).toBe(1);
	const boardAt = await y(page);
	const requests = await total(page);
	await page.locator(`li[aria-posinset="${last}"] a`).click();
	await page.waitForURL('**/pin/*');

	await page.evaluate(() => history.back());
	await page.locator(`li[aria-posinset="${last}"]`).waitFor();
	await expect.poll(() => y(page)).toBe(boardAt);
	await expect.poll(() => page.evaluate(() => document.activeElement?.closest('li')?.getAttribute('aria-posinset'))).toBe(String(last));

	await page.getByRole('button', { name: 'Go back' }).click();
	await page.waitForURL(`**${PERSON}`);
	await expect.poll(() => y(page)).toBe(personAt);
	expect(await tiles.count()).toBe(24);
	await expect.poll(() => page.evaluate(() => document.activeElement?.closest('[data-board]')?.getAttribute('data-board'))).toBe('519');
	expect(await total(page)).toBe(requests);

	// The same board opened anew starts at the top.
	await page.getByRole('link', { name: /Letters 19/ }).click();
	await page.waitForURL('**/board-19');
	await page.locator('li').first().waitFor();
	await expect.poll(() => y(page)).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

test('sections: words under the board, each with its own pins, and the choice is kept on the way back', async () => {
	const { page, close } = await begin();
	await enter(page, BOARD);
	await page.getByRole('tab', { name: 'Jugs' }).click();
	await page.locator('[data-pin="1300"] a').waitFor();
	expect(await page.locator('[data-pin="1000"]').count()).toBe(0);
	await page.locator('[data-pin="1300"] a').click();
	await page.waitForURL('**/pin/1300');
	await page.evaluate(() => history.back());
	await page.locator('[data-pin="1300"]').waitFor();
	expect(await page.getByRole('tab', { name: 'Jugs' }).getAttribute('aria-selected')).toBe('true');
	await page.getByRole('tab', { name: 'All' }).click();
	await page.locator('[data-pin="1000"]').waitFor();
	await close();
});

test('the name goes into the bar when it scrolls away, and long text opens', async () => {
	const { page, close } = await begin();
	await enter(page, BOARD);
	await page.locator('li').first().waitFor();
	const name = page.locator('header .name');
	expect(await name.evaluate((e) => getComputedStyle(e).opacity)).toBe('0');
	const more = page.getByRole('button', { name: 'More', exact: true });
	await more.click();
	expect(await page.getByRole('button', { name: 'Less' }).getAttribute('aria-expanded')).toBe('true');
	await page.evaluate(() => scrollTo(0, 900));
	await expect.poll(() => name.evaluate((e) => getComputedStyle(e).opacity)).toBe('1');
	expect(await page.locator('header').evaluate((e) => e.getBoundingClientRect().top)).toBe(0);
	await close();
});

test('parts fail alone: profile, boards, sections and pins', async () => {
	const { page, problems, close } = await begin();
	await fail(page, { UserResource: 'TIMEOUT' });
	await enter(page, PERSON);
	await page.locator('[data-board]').first().waitFor();
	await page.getByText('This is taking too long.').waitFor();
	await fail(page, {});
	await page.getByRole('button', { name: 'Try again' }).click();
	await page.getByRole('heading', { name: 'Studio Alder' }).waitFor();

	await fail(page, { BoardResource: 'TIMEOUT', BoardSectionsResource: 'TIMEOUT' });
	await page.getByRole('link', { name: /^Spring table 1 / }).click();
	await page.waitForURL(`**${BOARD}`);
	await page.locator('li').first().waitFor();
	await page.getByText('This is taking too long.').waitFor();
	await fail(page, { BoardSectionsResource: 'TIMEOUT' });
	await page.getByRole('button', { name: 'Try again' }).click();
	await page.getByText("The sections of this board didn't load.").waitFor();
	expect(await page.locator('li').count()).toBeGreaterThan(4);
	await fail(page, {});
	await page.getByRole('button', { name: 'Try again' }).click();
	await page.getByRole('tab', { name: 'Jugs' }).waitFor();

	await fail(page, { BoardFeedResource: 'TIMEOUT' });
	await expect.poll(async () => {
		await bottom(page);
		return page.getByRole('button', { name: 'Try again' }).count();
	}).toBe(1);
	expect(await page.getByRole('heading', { level: 1, name: 'Spring table' }).count()).toBe(1);
	expect(problems).toEqual([]);
	await close();
});

test('boards that need an account: the pins open by themselves and the tab says why', async () => {
	const { page, close } = await begin();
	const body = readFileSync(join(import.meta.dirname, '../harness/fixtures/error_login_required_412.json'), 'utf8');
	await fail(page, { BoardsFeedResource: { status: 412, body } });
	await enter(page, PERSON);
	await page.locator('[data-pin]').first().waitFor();
	expect(await page.getByRole('tab', { name: 'Pictures' }).getAttribute('aria-selected')).toBe('true');
	await page.getByRole('tab', { name: 'Boards' }).click();
	await page.getByText('only to people with an account').waitFor();
	await page.getByRole('button', { name: 'See pictures' }).click();
	await page.locator('[data-pin]').first().waitFor();
	await close();
});

const KINDS: [string, unknown, RegExp][] = [
	['offline', 'OFFLINE', /No connection\./],
	['route-down', 'ROUTE_DOWN', /Pinterest can't be reached right now\./],
	['route-blocked', 'BLOCKED', /Pictures are paused\./],
	['not-on-route', 'NOT_ON_ROUTE', /This doesn't work with an instance\./],
	['refused', { status: 429, body: '' }, /Pinterest isn't answering right now\./],
	['unreadable', { status: 200, body: '{}' }, /Pinfold couldn't read what Pinterest sent\./],
	['timeout', 'TIMEOUT', /This is taking too long\./],
	['cancelled', 'CANCELLED', /Stopped\./],
	['not-found', { status: 404, body: '{"resource_response":{"status":"failure","http_status":404,"error":{"http_status":404}}}' }, /isn't public/]
];
test.each(KINDS)('%s: one clear message on board and profile', async (_kind, how, text) => {
	const { page, problems, close } = await begin();
	const all = ['UserResource', 'BoardsFeedResource', 'UserPinsResource', 'BoardResource', 'BoardFeedResource'];
	await fail(page, Object.fromEntries(all.map((r) => [r, how])));
	for (const path of [BOARD, PERSON]) {
		await enter(page, path);
		await page.getByText(text).first().waitFor();
		await page.waitForTimeout(100);
		expect(await page.getByText(text).count()).toBe(1);
		expect(await page.locator('h1').count()).toBe(1);
	}
	expect(problems).toEqual([]);
	await close();
});

test('a hidden person: nothing is asked, a notice says so, and one tap shows them again', async () => {
	const { page, problems, close } = await begin();
	await enter(page, PERSON);
	await page.locator('[data-board]').first().waitFor();
	await page.getByRole('button', { name: 'More actions' }).click();
	await page.getByRole('button', { name: 'Hide everything from Studio Alder' }).click();
	await page.getByText('You have hidden Studio Alder.').waitFor();
	await page.locator('.toast').getByText('Listed in Settings, Hidden').waitFor();
	expect(await page.locator('[data-board]').count()).toBe(0);

	const before = await total(page);
	await enter(page, BOARD);
	await page.getByText('You have hidden Studio Alder.').waitFor();
	expect(await total(page)).toBe(before);
	await page.getByRole('button', { name: 'Show again' }).click();
	await page.locator('[data-pin]').first().waitFor();
	expect(problems).toEqual([]);
	await close();
});

test('follow and unfollow, a note says what it does, and a failed write is not shown as followed', async () => {
	const { page, close } = await begin();
	await enter(page, BOARD);
	const follow = page.getByRole('button', { name: 'Follow Spring table', exact: true });
	await follow.waitFor();
	await expect.poll(() => follow.isEnabled()).toBe(true);
	await page.evaluate(() => void (window.__pinfold.store.failWrites = 'STORAGE_FULL'));
	await follow.click();
	await page.getByText("Not saved. The phone's storage is full.").waitFor();
	expect(await follow.count()).toBe(1);
	await page.evaluate(() => void (window.__pinfold.store.failWrites = null));
	await follow.click();
	await page.getByText('New pictures from Spring table will show up on Home').waitFor();
	const saved = await page.evaluate(() => Object.values(window.__pinfold.store.dump().follow).map((v) => JSON.parse(v).value));
	expect(saved).toMatchObject([{ kind: 'board', board: { id: '500', name: 'Spring table', slug: 'board-0' } }]);
	await page.getByRole('button', { name: 'Following Spring table' }).click();
	await follow.waitFor();
	await page.getByText('No longer following Spring table').waitFor();
	await page.getByRole('button', { name: 'Undo' }).click();
	await page.getByRole('button', { name: 'Following Spring table' }).waitFor();
	await close();
});

const saveAll = (page: Page) => page.getByRole('button', { name: 'Save all as a collection' }).click();
const dump = (page: Page) => page.evaluate(() => window.__pinfold.store.dump());
const place = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name }).click();
const slow = (page: Page, ms: number) => page.evaluate((ms) => void (window.__pinfold.router.delayMs = ms), ms);

test('the button for following stays inside a small screen, also with long words in large letters', async () => {
	for (const path of ['/board/example_user/example-board', '/person/example_user']) {
		const { page, close } = await app.open(path, { seed: seedOf({}), width: 320, height: 640, textScale: 2, locale: 'my' });
		await page.locator('.both').first().waitFor();
		await page.waitForTimeout(300);
		expect(await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth]), path).toEqual([320, 320]);
		await close();
	}
});

test('a whole board becomes a collection while the user goes on, and can be stopped on the way', async () => {
	const { page, problems, close } = await begin();
	await enter(page, BOARD);
	await page.locator('li').first().waitFor();
	await slow(page, 300);
	await saveAll(page);
	await page.locator('.toast').getByText('You can go on browsing. Spring table fills up by itself.').waitFor();
	await page.getByRole('link', { name: /^Saving \d+ of 214$/ }).waitFor();
	await place(page, 'Library');
	await page.getByRole('link', { name: /Spring table Saving \d+ of 214/ }).click();
	await page.getByRole('button', { name: 'Stop' }).click();
	await page.locator('.toast').getByText(/^Stopped\. \d+ pictures are in Spring table\.$/).waitFor();
	const requests = await asked(page, 'BoardFeedResource');
	await page.waitForTimeout(1200);
	expect(await asked(page, 'BoardFeedResource')).toBe(requests);

	await slow(page, 0);
	await page.getByRole('main').getByRole('button', { name: 'Go on' }).click();
	await place(page, 'Home');
	await page.locator('.toast').getByText(`Saved ${25 * BOARD_PAGES} pictures in Spring table`).waitFor({ timeout: 20_000 });
	await page.locator('.toast').getByRole('button', { name: 'Open' }).click();
	await page.getByRole('heading', { name: 'Spring table' }).waitFor();
	const { pin, collection } = await dump(page);
	expect([Object.keys(pin).length, Object.keys(collection).length]).toEqual([25 * BOARD_PAGES, 1]);
	expect(problems).toEqual([]);
	await close();
});

test('saving a board says why it stopped, and trying again goes on from there', async () => {
	const { page, close } = await begin();
	await enter(page, BOARD);
	await page.locator('li').first().waitFor();
	await fail(page, { BoardFeedResource: 'OFFLINE' });
	await saveAll(page);
	await page.locator('.toast').getByText("Spring table isn't complete yet. No connection.").waitFor();
	await page.getByRole('link', { name: 'Stopped 0 of 214' }).waitFor();
	await fail(page, {});
	await page.locator('.toast').getByRole('button', { name: 'Try again' }).click();
	await page.getByRole('link', { name: 'Saved Spring table' }).waitFor({ timeout: 20_000 });
	expect(Object.keys((await dump(page)).pin)).toHaveLength(25 * BOARD_PAGES);
	await close();
});

test('All saved does not move under the finger while a board comes in above', async () => {
	const { page, close } = await begin({ seed: seedOf({ pins: 100 }) });
	await enter(page, BOARD);
	await page.locator('li').first().waitFor();
	await slow(page, 400);
	await saveAll(page);
	await place(page, 'Library');
	await page.getByRole('link', { name: /^All saved/ }).click();
	await page.locator('[data-screen=collection] li').first().waitFor();
	await page.evaluate(() => scrollTo(0, 5000));
	await page.waitForTimeout(300);
	const first = () => page.evaluate(() => {
		const e = [...document.querySelectorAll<HTMLElement>('main [data-pin]')].find((e) => e.getBoundingClientRect().top > 100)!;
		return [e.dataset.pin, Math.round(e.getBoundingClientRect().top)];
	});
	const [id, top] = await first();
	const had = Object.keys((await dump(page)).pin).length;
	await expect.poll(async () => Object.keys((await dump(page)).pin).length, { timeout: 10_000 }).toBeGreaterThan(had + 25);
	await page.waitForTimeout(100);
	const now = await page.locator(`[data-pin="${id}"]`).evaluate((e) => e.getBoundingClientRect().top);
	expect(Math.abs(now - Number(top))).toBeLessThan(40);
	await close();
});

test('AI pictures of a board are not saved while they are turned off, and that is said', async () => {
	const { page, close } = await begin();
	await page.evaluate(() => {
		const fake = window.__pinfold.router;
		const before = fake.handler!;
		fake.handler = (q) => {
			const r = before(q);
			if (!r || typeof r === 'string' || !q.url.pathname.includes('/BoardFeedResource/')) return r;
			const body = JSON.parse(r.body!);
			body.resource_response.data[0].digital_media_source_type = 16;
			return { ...r, body: JSON.stringify(body) };
		};
	});
	await enter(page, BOARD);
	await page.locator('li').first().waitFor();
	await saveAll(page);
	await page.locator('.toast').getByText(`Saved ${24 * BOARD_PAGES} pictures in Spring table`).waitFor({ timeout: 20_000 });
	expect(await page.locator('.toast').innerText()).toMatch(/5 pictures are left out/);
	expect(Object.keys((await dump(page)).pin)).toHaveLength(24 * BOARD_PAGES);
	await close();
});

test('refresh and share are in the menu, and the link has nothing extra', async () => {
	const { page, close } = await begin();
	await enter(page, BOARD);
	await page.locator('li').first().waitFor();
	await page.getByRole('tab', { name: 'Jugs' }).waitFor();
	await page.getByRole('button', { name: 'More actions' }).click();
	await page.getByRole('button', { name: 'Refresh' }).click();
	await expect.poll(() => asked(page, 'BoardResource')).toBe(2);
	await expect.poll(() => asked(page, 'BoardSectionsResource')).toBe(2);
	await expect.poll(() => asked(page, 'BoardFeedResource')).toBeGreaterThan(1);
	await page.getByRole('button', { name: 'More actions' }).click();
	// Opened again at once: the first sheet may still be sliding out.
	await page.getByRole('button', { name: 'Share link' }).last().click();
	await expect.poll(() => page.evaluate(() => window.__pinfold.device.calls.filter((c) => c.method === 'shareText'))).toEqual([
		{ method: 'shareText', args: { text: `https://www.pinterest.com/${OWNER}/board-0/` } }
	]);
	await close();
});

const SCREENS: { name: string; path: string; fails?: Record<string, unknown>; then?: (p: Page) => Promise<unknown>; options?: OpenOptions; delay?: number }[] = [
	{ name: 'board', path: BOARD, then: (p) => p.getByRole('tab', { name: 'Jugs' }).waitFor() },
	{ name: 'person', path: PERSON, then: (p) => p.locator('[data-board]').first().waitFor() },
	{
		name: 'person-pins', path: PERSON, then: async (p) => {
			await p.getByRole('tab', { name: 'Pictures' }).click();
			await p.locator('li').first().waitFor();
		}
	},
	{ name: 'board-error', path: BOARD, fails: { BoardResource: 'TIMEOUT' }, then: (p) => p.getByRole('alert').waitFor() },
	{ name: 'board-gone', path: BOARD, fails: { BoardResource: { status: 404, body: '{"resource_response":{"error":{"http_status":404}}}' } }, then: (p) => p.getByText("isn't public").waitFor() },
	{ name: 'board-sections-failed', path: BOARD, fails: { BoardSectionsResource: 'TIMEOUT' }, then: (p) => p.getByText('sections of this board').waitFor() },
	{
		name: 'person-hidden', path: PERSON, then: async (p) => {
			await p.locator('[data-board]').first().waitFor();
			await p.getByRole('button', { name: 'More actions' }).click();
			await p.waitForTimeout(300);
			await p.getByRole('button', { name: /Hide everything/ }).click();
			await p.getByText('You have hidden').waitFor();
		}
	},
	{
		name: 'menu', path: PERSON, then: async (p) => {
			await p.locator('[data-board]').first().waitFor();
			await p.getByRole('button', { name: 'More actions' }).click();
			await p.getByRole('dialog').waitFor();
		}
	},
	{
		name: 'board-following', path: BOARD, then: async (p) => {
			await p.locator('li').first().waitFor();
			await p.getByRole('button', { name: /^Follow / }).click();
			await p.getByRole('button', { name: /^Following / }).waitFor();
		}
	},
	{
		name: 'board-saving', path: BOARD, then: async (p) => {
			await p.locator('li').first().waitFor();
			await slow(p, 5000);
			await saveAll(p);
			await p.getByRole('link', { name: /^Saving / }).waitFor();
		}
	},
	{
		name: 'board-stopped', path: BOARD, then: async (p) => {
			await p.locator('li').first().waitFor();
			await fail(p, { BoardFeedResource: 'OFFLINE' });
			await saveAll(p);
			await p.getByRole('link', { name: /^Stopped / }).click();
			await p.getByRole('main').getByRole('button', { name: 'Go on' }).waitFor();
		}
	},
	{ name: 'board-loading', path: BOARD, delay: 5000 },
	{ name: 'person-loading', path: PERSON, delay: 5000 },
	{ name: 'person-wide', path: PERSON, options: { width: 860, height: 600 }, then: (p) => p.locator('[data-board]').first().waitFor() },
	{
		name: 'board-scrolled', path: BOARD, then: async (p) => {
			await p.locator('li').first().waitFor();
			await p.evaluate(() => scrollTo(0, 700));
		}
	}
];

const LOOKS = ['light', 'dark', 'black'].flatMap((theme) => [1, 2].map((textScale) => ({ theme, textScale })));
test.each(LOOKS)('$theme at $textScale x text: axe, names, control sizes, nothing wider than the screen', async ({ theme, textScale }) => {
	const queue = [...SCREENS];
	const found: string[] = [];
	const work = async () => {
		for (let s = queue.shift(); s; s = queue.shift()) {
			const { page, problems, close } = await begin({ textScale, ...s.options });
			await page.evaluate((t) => void (document.documentElement.dataset.theme = t), theme);
			await fail(page, s.fails ?? {});
			await page.evaluate((ms) => void (window.__pinfold.router.delayMs = ms), s.delay ?? 0);
			await enter(page, s.path);
			await s.then?.(page);
			await page.waitForTimeout(500);
			if (SHOTS) await page.screenshot({ path: `${SHOTS}/${s.name}-${theme}-${textScale}.png` });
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
			found.push(...[...bad, ...problems].map((b) => `${s.name}: ${b}`));
			await close();
		}
	};
	await Promise.all([work(), work(), work()]);
	expect(found).toEqual([]);
});
