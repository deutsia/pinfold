import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { FakeSeed } from '../../src/lib/native/fake/control.ts';
import type { Incoming, Op } from '../../src/lib/native/index.ts';
import { drawnPictures } from '../ui/art.ts';
import { seedOf } from '../library/seed.ts';
import { nativeBack, startHarness, type Harness, type OpenOptions } from '../harness/browser.ts';

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const FRESH: FakeSeed = { route: { config: null, blocked: 'unset' } };
const setting = (k: string, v: unknown): Op => ({ ns: 'setting', k, v: JSON.stringify(v) });
/** The name of the first screen while nothing is followed. */
const HOME = 'Home';
const USED: FakeSeed = { store: [setting('onboarded', true)] };
const CLIP = { url: 'https://v1.pinimg.com/videos/mc/720p/aa/bb/cc/clip.mp4', type: 'mp4' as const, durationMs: 17_000, w: 720, h: 1280 };

let app: Harness;
beforeAll(async () => {
	app = await startHarness();
});
afterAll(() => app?.close());

const at = (page: Page) => page.evaluate(() => location.pathname + location.search);
const arrive = (page: Page, path: string) => expect.poll(() => at(page), { timeout: 5000 }).toBe(path);
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name }).waitFor({ timeout: 5000 });

/** Follows a link inside the app, as a tap on a tile or a row does. */
async function follow(page: Page, href: string) {
	await page.evaluate((href) => {
		const a = Object.assign(document.createElement('a'), { href });
		document.querySelector('main')!.append(a);
		a.click();
	}, href);
	await arrive(page, href);
}
const tab = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name }).click();
const active = (page: Page) => page.locator('nav [aria-current]').innerText();
const send = (page: Page, i: Incoming) => page.evaluate((i) => window.__pinfold.device.emitIncoming(i), i);
const requests = (page: Page) => page.evaluate(() => window.__pinfold.router.requests.length);
/** Requests for what a link leads to. Home loads its own pictures meanwhile. */
const lookups = (page: Page) =>
	page.evaluate(() => window.__pinfold.router.requests.filter((r) => r.kind !== 'api' || /\/PinResource\//.test(r.url)).length);

const open = (path: string, seed: FakeSeed, options: OpenOptions = {}) => app.open(path, { seed, ...options });

test('first run: every address leads to the welcome screen, no request is made, and the button leads to Home', async () => {
	const { page, problems, close } = await open('/pin/123', FRESH);
	const media: string[] = [];
	page.on('request', (r) => r.url().includes('/_pf/') && media.push(r.url()));
	await heading(page, 'Find pictures you love, ad free');
	expect(await at(page)).toBe('/welcome');
	await expect.poll(() => page.getByRole('navigation').count()).toBe(0);
	await page.evaluate(() => {
		const a = Object.assign(document.createElement('a'), { href: '/search' });
		document.querySelector('main')!.append(a);
		a.click();
	});
	await send(page, { kind: 'text', value: 'https://www.pinterest.com/pin/55/' });
	await page.waitForTimeout(300);
	expect(await at(page)).toBe('/welcome');
	expect(await page.getByRole('dialog').count()).toBe(0);
	expect(await requests(page)).toBe(0);
	expect(await page.evaluate(() => window.__pinfold.router.prefetched.length)).toBe(0);
	expect(media).toEqual([]);

	// Nothing to decide here but to begin.
	expect(await page.locator('main').getByRole('button').count()).toBe(1);
	expect(await page.locator('main').innerText()).not.toMatch(/instance|connection|sees/i);
	await page.getByRole('button', { name: 'Get started' }).click();
	await heading(page, 'What do you like?');
	await page.getByRole('button', { name: 'recipes' }).click();
	await page.getByRole('button', { name: 'tattoos' }).click();
	await page.getByRole('button', { name: 'tattoos' }).click();
	expect(await page.getByRole('button', { name: 'recipes' }).getAttribute('aria-pressed')).toBe('true');
	await page.getByRole('button', { name: 'Follow 1 topic' }).click();
	// What another app sent meanwhile was kept until now.
	await arrive(page, '/pin/55');
	const { setting: kept, follow: followed } = await page.evaluate(() => window.__pinfold.store.dump());
	expect(kept).toEqual({ onboarded: 'true' });
	expect(Object.keys(followed)).toEqual(['topic:recipes']);
	await nativeBack(page);
	await heading(page, 'Home');
	expect(problems).toEqual([]);
	await close();
});

test('first run: the welcome screen is never wider than the screen', async () => {
	for (const [width, locale, textScale] of [[360, 'en-US', 1], [630, 'en-US', 1], [650, 'en-US', 1], [673, 'en-US', 1], [673, 'ar', 1], [700, 'en-US', 1], [760, 'ar', 1.15], [900, 'en-US', 1]] as const) {
		const { page, close } = await app.open('/welcome', { width, height: 841, locale, textScale });
		await page.locator('h1').waitFor();
		const seen = await page.evaluate(() => {
			scrollBy(200, 0);
			scrollBy(-400, 0);
			return [innerWidth, document.documentElement.scrollWidth, scrollX];
		});
		expect(seen, `${width} ${locale}`).toEqual([width, width, 0]);
		await close();
	}
});

test('first run: every address leads there, and the topics can be skipped', async () => {
	const { page, close } = await open('/settings/instance', FRESH);
	await arrive(page, '/welcome');
	await page.getByRole('button', { name: 'Get started' }).click();
	await heading(page, 'What do you like?');
	await page.getByRole('button', { name: 'Skip for now' }).click();
	await heading(page, HOME);
	await close();
});

test('first run: when the phone cannot store it, that is said and nothing starts', async () => {
	const { page, close } = await open('/', FRESH);
	await page.evaluate(() => (window.__pinfold.store.failWrites = 'STORAGE_FULL'));
	await page.getByRole('button', { name: 'Get started' }).click();
	await page.getByRole('alert').getByText(/storage is full/).waitFor();
	expect(await at(page)).toBe('/welcome');
	await close();
});

test('each place keeps its own screens; Back goes down them, then Home, then nowhere', async () => {
	const { page, problems, close } = await open('/', USED);
	await heading(page, HOME);
	await follow(page, '/person/anna');
	expect(await active(page)).toBe('Home');
	await tab(page, 'Search');
	await arrive(page, '/search');
	await follow(page, '/search/results?q=a');
	await follow(page, '/board/anna/one');
	await tab(page, 'Library');
	await arrive(page, '/library');
	await tab(page, 'Search');
	await arrive(page, '/board/anna/one');
	expect(await active(page)).toBe('Search');
	await tab(page, 'Home');
	await arrive(page, '/person/anna');
	// This cuts off everything the browser had after this screen.
	await follow(page, '/board/anna/two');
	await tab(page, 'Search');
	await arrive(page, '/board/anna/one');
	await nativeBack(page);
	await arrive(page, '/search/results?q=a');
	// The arrow in a header.
	await page.evaluate(() => history.back());
	await arrive(page, '/search');
	await nativeBack(page);
	await arrive(page, '/board/anna/two');
	expect(await active(page)).toBe('Home');
	await nativeBack(page);
	await arrive(page, '/person/anna');
	await nativeBack(page);
	await arrive(page, '/');
	await nativeBack(page);
	await page.waitForTimeout(200);
	expect(await at(page)).toBe('/');
	expect(problems).toEqual([]);
	await close();
});

test('two quick taps on Back go back two screens', async () => {
	const { page, close } = await open('/', USED);
	await heading(page, HOME);
	for (const p of ['/person/a', '/person/b', '/person/c']) await follow(page, p);
	await Promise.all([nativeBack(page), nativeBack(page)]);
	await arrive(page, '/person/a');
	await page.waitForTimeout(200);
	expect(await at(page)).toBe('/person/a');
	await close();
});

test('two quick taps in the bar end on the second place', async () => {
	/** Taps these one after another, in the same moment. */
	const taps = (page: Page, ...names: string[]) =>
		page.evaluate((names) => {
			const all = [...document.querySelectorAll<HTMLElement>('nav button')];
			for (const name of names) all.find((b) => b.textContent!.trim() === name)!.click();
		}, names);
	const ends = async (page: Page, path: string, name: string) => {
		await page.waitForTimeout(700);
		expect([await at(page), await active(page)]).toEqual([path, name]);
	};
	const { page, problems, close } = await open('/', USED);
	await heading(page, HOME);
	await taps(page, 'Library', 'Home');
	await ends(page, '/', 'Home');
	await taps(page, 'Search', 'Home', 'Library');
	await ends(page, '/library', 'Library');
	await tab(page, 'Home');
	await arrive(page, '/');
	await follow(page, '/person/anna');
	await taps(page, 'Library', 'Home');
	await ends(page, '/person/anna', 'Home');
	// The same one twice is one tap
	await tab(page, 'Library');
	await arrive(page, '/library');
	await taps(page, 'Home', 'Home');
	await ends(page, '/person/anna', 'Home');
	// The place that is open: to its first screen, then to the search field
	await tab(page, 'Search');
	await arrive(page, '/search');
	await follow(page, '/board/anna/one');
	await tab(page, 'Search');
	await arrive(page, '/search');
	await tab(page, 'Search');
	await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('INPUT');
	expect(problems).toEqual([]);
	await close();
});

test('a screen comes back at the place it was left, with and without its own history slot', async () => {
	const { page, close } = await open('/', USED);
	await heading(page, HOME);
	await page.addStyleTag({ content: 'main { min-height: 4000px }' });
	await page.evaluate(() => scrollTo(0, 900));
	await follow(page, '/person/anna');
	// The address changes before the screen does, and the new screen then starts at its top.
	await page.locator("main[data-screen='person']").waitFor();
	await page.waitForTimeout(100);
	await page.evaluate(() => scrollTo(0, 500));
	await tab(page, 'Library');
	await arrive(page, '/library');
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
	await tab(page, 'Home');
	await arrive(page, '/person/anna');
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(500);
	await tab(page, 'Library');
	await arrive(page, '/library');
	await follow(page, '/library/abc');
	await page.evaluate(() => history.back());
	await arrive(page, '/library');
	await nativeBack(page);
	await arrive(page, '/person/anna');
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(500);
	await nativeBack(page);
	await arrive(page, '/');
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(900);
	// Tapping the active place again goes to the top.
	await tab(page, 'Home');
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
	await close();
});

test('the active place goes to its first screen, and Back takes that back once; settings have no bar', async () => {
	const { page, close } = await open('/', USED);
	await heading(page, HOME);
	await follow(page, '/pin/1');
	await page.getByRole('navigation').waitFor();
	await follow(page, '/person/anna');
	await tab(page, 'Home');
	await arrive(page, '/');
	await nativeBack(page);
	await arrive(page, '/person/anna');
	await nativeBack(page);
	await arrive(page, '/pin/1');
	await tab(page, 'Home');
	await arrive(page, '/');
	await follow(page, '/settings');
	await expect.poll(() => page.getByRole('navigation').count()).toBe(0);
	await close();
});

test('more screens than the browser keeps', async () => {
	const { page, close } = await open('/', USED);
	await heading(page, HOME);
	for (let i = 1; i <= 54; i++) await follow(page, `/pin/${i}`);
	for (let i = 53; i >= 1; i--) {
		await page.evaluate(() => history.back());
		await arrive(page, `/pin/${i}`);
	}
	await page.evaluate(() => history.back());
	await arrive(page, '/');
	await close();
});

test('scrolled content does not run under the clock, and the picture page still starts behind it', async () => {
	const { page, close } = await open('/', USED);
	await page.locator('main li').first().waitFor();
	const strip = () => page.evaluate(() => {
		document.documentElement.style.setProperty('--safe-area-inset-top', '30px');
		const { height, position, backgroundImage } = getComputedStyle(document.body, '::before');
		return [height, position, /gradient/.test(backgroundImage)];
	});
	expect(await strip()).toEqual(['30px', 'fixed', false]);
	await page.locator('main li a.cover').first().evaluate((a) => (a as HTMLElement).click());
	await page.waitForURL('**/pin/**');
	// Only a veil, so that the clock can be read on a dark photo and over text.
	await expect.poll(strip).toEqual(['37.5px', 'fixed', true]);
	expect(await page.locator('.hero').evaluate((e) => e.getBoundingClientRect().top)).toBe(0);
	await page.locator('main li').first().waitFor();
	await page.evaluate(() => scrollTo(0, document.querySelector('.hero')!.getBoundingClientRect().bottom + 40));
	await expect.poll(strip).toEqual(['30px', 'fixed', false]);
	await page.evaluate(() => scrollTo(0, 0));
	await expect.poll(strip).toEqual(['37.5px', 'fixed', true]);
	await close();
});

test('a new text size in the phone settings keeps the screen and the place', async () => {
	const { page, close } = await open('/', USED);
	await page.locator('main li').first().waitFor();
	await page.evaluate(() => scrollTo(0, 700));
	await page.waitForTimeout(300);
	const seen = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main [data-pin]')]
		.filter((e) => e.getBoundingClientRect().bottom > 80 && e.getBoundingClientRect().top < innerHeight).map((e) => e.dataset.pin));
	const before = await seen();
	const columns = () => page.evaluate(() => new Set([...document.querySelectorAll('main [data-pin]')].map((e) => Math.round(e.getBoundingClientRect().left))).size);
	const wide = await columns();
	await page.evaluate(() => void (document.documentElement.style.fontSize = '32px'));
	await page.waitForTimeout(500);
	expect((await seen()).some((id) => before.includes(id))).toBe(true);
	expect(await columns()).toBeLessThanOrEqual(wide);
	expect(await page.evaluate(() => scrollY)).toBeGreaterThan(100);
	await close();
});

test('sideways nothing but the picture page and backgrounds lies under the camera', async () => {
	const { page, close } = await open('/', seedOf({ pins: 12, collections: [['Kitchen', [1, 2]]], settings: { onboarded: true }, change: (n) => (n === 3 ? { video: CLIP } : {}) }), { width: 800, height: 360 });
	await page.addInitScript(() => addEventListener('DOMContentLoaded', () => document.documentElement.style.setProperty('--safe-area-inset-left', '50px')));
	for (const path of ['/', '/search/results?q=cups', '/library', '/library/all', '/library/recent', '/library/search', '/import', '/person/anna', '/settings', '/pin/1']) {
		await page.goto(new URL(path, page.url()).href);
		await page.locator('main').first().waitFor();
		await page.waitForTimeout(700);
		const under = await page.evaluate(() =>
			[...document.querySelectorAll('main :is(p, h2, a, input, button, li, label)')]
				.filter((e) => !e.closest('.hero, .only-spoken') && e.checkVisibility())
				.map((e) => ({ e: e.outerHTML.slice(0, 90), ...e.getBoundingClientRect().toJSON() }))
				.filter((r) => r.width > 1 && r.height > 1 && r.left < 50)
				.map((r) => `${Math.round(r.left)} ${r.e}`)
		);
		expect(under, path).toEqual([]);
	}
	await page.goto(new URL('/pin/700000000003', page.url()).href);
	await page.locator('.hero .mark').waitFor();
	expect((await page.locator('.hero .mark').boundingBox())!.x).toBeGreaterThanOrEqual(50);
	await page.goto(new URL('/library', page.url()).href);
	await page.getByRole('button', { name: 'New collection' }).click();
	expect((await page.getByRole('dialog').getByRole('textbox').boundingBox())!.x).toBeGreaterThanOrEqual(50);
	await close();
});

test('links from other apps open, words are asked about first, and Back closes the question', async () => {
	const { page, problems, close } = await open('/', USED);
	await heading(page, HOME);
	await send(page, { kind: 'text', value: 'small garden' });
	const sheet = page.getByRole('dialog', { name: 'Search for this?' });
	await sheet.getByText('small garden').waitFor();
	expect(await at(page)).toBe('/');
	await nativeBack(page);
	await sheet.waitFor({ state: 'detached' });
	expect(await at(page)).toBe('/');

	await send(page, { kind: 'text', value: 'Look at https://www.pinterest.com/pin/123456/' });
	await arrive(page, '/pin/123456');
	await nativeBack(page);
	await arrive(page, '/');

	await page.evaluate(() => (window.__pinfold.router.failWith = 'ROUTE_DOWN'));
	await send(page, { kind: 'text', value: 'https://pin.it/abc123' });
	await page.getByText("pin.it/abc123 couldn't be opened.").waitFor();
	expect(await at(page)).toMatch(/^\/link\?to=/);
	await page.evaluate(() => (window.__pinfold.router.failWith = null));
	await page.getByRole('button', { name: 'Try again' }).click();
	await arrive(page, '/pin/23292123068924021');
	await nativeBack(page);
	await arrive(page, '/');

	await send(page, { kind: 'link', value: 'pinfold://import/aB3x' });
	await arrive(page, '/import?code=aB3x');
	await send(page, { kind: 'link', value: 'pinfold://other' });
	await page.getByText("Pinfold can't open this link.").first().waitFor();
	expect(await at(page)).toBe('/import?code=aB3x');
	expect(problems).toEqual([]);
	await close();
});

test('the link to the screen that is there already adds no second one, and a short link that failed is looked up again', async () => {
	const { page, problems, close } = await open('/', USED);
	await heading(page, HOME);
	const pin: Incoming = { kind: 'link', value: 'https://www.pinterest.com/pin/123456/' };
	await send(page, pin);
	await arrive(page, '/pin/123456');
	await send(page, pin);
	await page.waitForTimeout(500);
	await nativeBack(page);
	await arrive(page, '/');

	const short: Incoming = { kind: 'link', value: 'https://pin.it/abc123' };
	const led = '/pin/23292123068924021';
	await page.evaluate(() => (window.__pinfold.router.failWith = 'OFFLINE'));
	await send(page, short);
	await page.getByText("pin.it/abc123 couldn't be opened.").waitFor();
	await page.evaluate(() => (window.__pinfold.router.failWith = null));
	await send(page, short);
	await arrive(page, led);
	// Once more from the picture it led to, and then twice while it is still being looked up.
	await send(page, short);
	await page.waitForTimeout(1000);
	expect(await at(page)).toBe(led);
	await nativeBack(page);
	await arrive(page, '/');
	await page.evaluate(() => (window.__pinfold.router.delayMs = 700));
	const looked = () => page.evaluate(() => window.__pinfold.router.requests.filter((r) => r.url.startsWith('https://pin.it/')).length);
	const before = await looked();
	await send(page, short);
	await page.waitForTimeout(200);
	await send(page, short);
	await arrive(page, led);
	expect(await looked()).toBe(before + 1);
	await nativeBack(page);
	await arrive(page, '/');
	await page.waitForTimeout(1000);
	expect(await at(page)).toBe('/');
	expect(problems).toEqual([]);
	await close();
});

test.each([
	['picture', 'https://www.pinterest.com/pin/123456/', /PinResource/],
	['person', 'https://www.pinterest.com/someone/', /UserResource/],
	['board', 'https://www.pinterest.com/alder/spring-table/', /BoardResource/],
	['search', 'https://www.pinterest.com/search/pins/?q=tea', /SearchResource/],
	['shared collection', 'https://pinfold.deutsia.com/#dIoVFYPRRoZ2P_-l_v-Juw', /deutsia/]
])('the link to a %s that failed loads again when it is opened again, and not once it is there', async (_, value, asks) => {
	const { page, problems, close } = await open('/', USED);
	await heading(page, HOME);
	const count = () => page.evaluate((s) => window.__pinfold.router.requests.filter((r) => new RegExp(s).test(r.url)).length, asks.source);
	const failure = page.locator('main').getByText('This is taking too long');
	await page.evaluate(() => (window.__pinfold.router.failWith = 'TIMEOUT'));
	await send(page, { kind: 'link', value });
	await failure.first().waitFor();
	const before = await count();
	await page.evaluate(() => (window.__pinfold.router.failWith = null));
	await send(page, { kind: 'link', value });
	await expect.poll(() => failure.count()).toBe(0);
	await expect.poll(count).toBeGreaterThan(before);
	await page.waitForTimeout(1500);
	expect(await failure.count()).toBe(0);
	const now = await count();
	if (!value.includes('#')) {
		await send(page, { kind: 'link', value });
		await page.waitForTimeout(700);
		expect(await count()).toBe(now);
	}
	expect(problems).toEqual([]);
	await close();
});

test('the link to the same search ends the typing of other words, and a cancelled collection is asked for again', async () => {
	const { page, problems, close } = await open('/', USED);
	await heading(page, HOME);
	const tea: Incoming = { kind: 'link', value: 'https://www.pinterest.com/search/pins/?q=tea' };
	await send(page, tea);
	await heading(page, 'tea');
	const field = page.getByRole('searchbox');
	await field.fill('coffee');
	await heading(page, 'Search');
	await send(page, tea);
	await heading(page, 'tea');
	expect(await field.inputValue()).toBe('tea');

	const shared: Incoming = { kind: 'link', value: 'https://pinfold.deutsia.com/#dIoVFYPRRoZ2P_-l_v-Juw' };
	const asked = () => page.evaluate(() => window.__pinfold.router.requests.filter((r) => /deutsia/.test(r.url)).length);
	await page.evaluate(() => (window.__pinfold.router.delayMs = 3000));
	await send(page, shared);
	await page.getByRole('button', { name: 'Cancel' }).click();
	await page.getByRole('button', { name: 'Cancel' }).waitFor({ state: 'detached' });
	const before = await asked();
	await send(page, shared);
	await expect.poll(asked).toBe(before + 1);
	// Once more while it is on its way.
	await send(page, shared);
	await page.waitForTimeout(500);
	expect(await asked()).toBe(before + 1);
	expect(problems).toEqual([]);
	await close();
});

test('a link from another app closes the sheet with collections and the full screen', async () => {
	const { page, problems, close } = await open('/pin/123456', USED);
	await page.getByRole('button', { name: 'Save', exact: true }).first().click();
	await page.getByRole('button', { name: /^Saved/ }).first().click();
	await page.getByRole('dialog').waitFor();
	await send(page, { kind: 'link', value: 'https://www.pinterest.com/alder/spring-table/' });
	await arrive(page, '/board/alder/spring-table');
	await page.getByRole('dialog').waitFor({ state: 'detached' });
	await nativeBack(page);
	await arrive(page, '/pin/123456');

	await page.getByRole('button', { name: 'Full screen' }).click();
	await page.locator('.viewer').waitFor();
	await send(page, { kind: 'link', value: 'https://www.pinterest.com/pin/123456/' });
	await page.locator('.viewer').waitFor({ state: 'detached' });
	expect(await at(page)).toBe('/pin/123456');
	expect(problems).toEqual([]);
	await close();
});

test('when Android ended the app behind the file dialog, that is said, with the way to try again', async () => {
	const { page, problems, close } = await open('/', USED);
	await heading(page, HOME);
	await page.evaluate(() => window.__pinfold.device.emitCutShort({ what: 'export' }));
	await page.locator('.toast').getByText("The file wasn't saved").waitFor();
	await page.evaluate(() => window.__pinfold.device.emitCutShort({ what: 'import' }));
	await page.locator('.toast').getByText('Android closed Pinfold while you were choosing a file.').waitFor();
	await page.getByRole('button', { name: 'Backup and import' }).click();
	await arrive(page, '/import');
	// Nothing is read or added before the user picks the file again.
	expect(await page.evaluate(() => window.__pinfold.device.calls.filter((c) => c.method === 'importFile').length)).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

test('a screen that throws does not stop the others, and can be tried again', async () => {
	const { page, close } = await open('/person/anna', USED);
	await page.getByRole('navigation').waitFor();
	await page.evaluate(() => {
		const { get } = URLSearchParams.prototype;
		URLSearchParams.prototype.get = function (name) {
			if (name === 'step') throw new TypeError('secret words');
			return get.call(this, name);
		};
		Object.assign(window, { heal: () => (URLSearchParams.prototype.get = get) });
	});
	await follow(page, '/welcome');
	await heading(page, 'This screen stopped working');
	expect(await page.locator('body').innerText()).not.toContain('secret');
	await page.getByRole('button', { name: 'Go back' }).click();
	await arrive(page, '/person/anna');
	await page.getByRole('navigation').waitFor();
	await follow(page, '/welcome');
	await heading(page, 'This screen stopped working');
	await page.evaluate(() => (window as unknown as { heal(): void }).heal());
	await page.getByRole('button', { name: 'Try again' }).click();
	await heading(page, 'Find pictures you love, ad free');
	await close();
});

test('an address the app does not have', async () => {
	const { page, close } = await open('/nowhere', USED);
	await heading(page, "This page doesn't exist.");
	await page.getByRole('button', { name: 'Go to Home' }).click();
	await arrive(page, '/');
	await close();
});

test('theme and accent follow the settings', async () => {
	const { page, close } = await open('/', { store: [setting('onboarded', true), setting('theme', 'black'), setting('accent', 'leaf')] });
	await heading(page, HOME);
	expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(0, 0, 0)');
	expect(await page.evaluate(() => document.documentElement.dataset.accent)).toBe('leaf');
	await close();
});

test('an instance that can no longer be used is asked about, and never replaced', async () => {
	const { page, close } = await open('/', { ...USED, route: { config: null, blocked: 'retired-instance' } });
	const sheet = page.getByRole('dialog', { name: 'Where should pictures come from?' });
	await sheet.getByText('The instance you used no longer works.').waitFor();
	await send(page, { kind: 'text', value: 'https://www.pinterest.com/pin/1/' });
	expect(await page.getByRole('dialog').count()).toBe(1);
	await page.keyboard.press('Escape');
	await arrive(page, '/pin/1');
	await close();
});

test('one tap goes on without an instance, or leads to picking another', async () => {
	const { page, close } = await open('/', { ...USED, route: { config: null, blocked: 'damaged' } });
	const sheet = page.getByRole('dialog', { name: 'Where should pictures come from?' });
	await sheet.getByText(/The way you used before no longer works\. Pinterest is the simplest, but it sees your internet address/).waitFor();
	await sheet.getByRole('button', { name: 'A Binternet instance' }).click();
	await arrive(page, '/settings/instance');
	await page.reload();
	await page.getByRole('button', { name: 'Use Pinterest', exact: true }).waitFor();
	await page.goBack();
	await sheet.getByRole('button', { name: 'Pinterest', exact: true }).click();
	await sheet.waitFor({ state: 'detached' });
	await page.locator('[data-pin]').first().waitFor();
	await close();
});

/** Seeds what the version before kept, then starts the app again. */
async function withOld(old: Record<string, string>, seed: FakeSeed, before?: (page: Page) => Promise<void>, options: OpenOptions = {}) {
	const opened = await app.open('/nowhere', options);
	await opened.context.addInitScript(({ old, seed }) => {
		window.__pinfoldSeed = seed;
		for (const [k, v] of Object.entries(old)) localStorage.setItem(k, v);
	}, { old, seed });
	await drawnPictures(opened.page);
	await before?.(opened.page);
	await opened.page.goto(app.origin, { waitUntil: 'load' });
	return opened;
}
const oldPins = (n: number) =>
	Array.from({ length: n }, (_, i) => ({
		id: String(1000 + i), title: `Old pin ${i}`, images: { '236x': `https://i.pinimg.com/236x/aa/bb/cc/sample${i}.jpg` }
	}));

test('old data: one message after the move, and damaged text can be kept', async () => {
	const { page, close } = await withOld(
		{ 'pinfold-favorites': JSON.stringify(oldPins(3)), 'pinfold-collages': '[{"id":"a","na' }, FRESH
	);
	await heading(page, HOME);
	await page.getByText('Favorites and collages are now together in Library.').first().waitFor();
	const sheet = page.getByRole('dialog', { name: "Some old data couldn't be read" });
	await sheet.getByText('collages').waitFor();
	await sheet.getByRole('button', { name: 'Save as a file' }).click();
	await sheet.waitFor({ state: 'detached' });
	const saved = await page.evaluate(() => window.__pinfold.device.calls.filter((c) => c.method === 'exportFile').map((c) => c.args));
	expect(JSON.parse((saved[0] as { text: string }).text)).toEqual({ 'pinfold-collages': '[{"id":"a","na' });
	expect(Object.keys((await page.evaluate(() => window.__pinfold.store.dump())).meta)).toEqual(['migration']);
	await close();
});

/** Makes the fake store fail from the first call on. */
const failing = (what: 'failWrites' | 'failReads', code: string) => async (page: Page) => {
	await page.addInitScript(({ what, code }) => {
		let control: Window['__pinfold'];
		Object.defineProperty(window, '__pinfold', {
			configurable: true,
			get: () => control,
			set: (v) => {
				control = v;
				Object.assign(v.store, { [what]: code });
			}
		});
	}, { what, code });
};

test('old data that cannot be moved is shown, and trying again works', async () => {
	const old = { 'pinfold-favorites': JSON.stringify(oldPins(5)), 'pinfold-collages': JSON.stringify([{ id: 'a', name: 'Kitchen', pins: oldPins(2) }]) };
	const { page, close } = await withOld(old, FRESH, failing('failWrites', 'STORAGE_FULL'));
	await heading(page, "Your library isn't moved yet");
	await page.getByRole('tab', { name: 'Kitchen' }).click();
	await expect.poll(() => page.locator('li [data-pin]').count()).toBe(2);
	await expect.poll(() => page.locator('img.shown').count()).toBe(2);
	await page.evaluate(() => (window.__pinfold.store.failWrites = null));
	await page.getByRole('button', { name: 'Try again' }).click();
	await heading(page, HOME);
	expect(Object.keys((await page.evaluate(() => window.__pinfold.store.dump())).pin)).toHaveLength(5);
	await close();
});

test('storage that cannot be read: try again', async () => {
	const { page, close } = await withOld({}, USED, failing('failReads', 'STORAGE_ERROR'));
	await page.getByRole('heading', { level: 1 }).waitFor();
	expect(await page.getByRole('heading', { level: 1 }).innerText()).toBe("Pinfold can't open your library");
	await page.evaluate(() => (window.__pinfold.store.failReads = null));
	await page.getByRole('button', { name: 'Try again' }).click();
	await heading(page, HOME);
	await close();
});

test('full storage at the start says so and does not offer to erase the library', async () => {
	const { page, close } = await withOld({}, USED, failing('failReads', 'STORAGE_FULL'));
	await heading(page, "Pinfold can't open your library");
	await page.getByText("The phone's storage is full. Everything you saved is still here. Free some space, then try again.").waitFor();
	expect(await page.getByRole('main').getByRole('button').allInnerTexts()).toEqual(['Try again', 'Copy details']);
	await page.evaluate(() => (window.__pinfold.store.failReads = 'STORAGE_ERROR'));
	await page.getByRole('button', { name: 'Try again' }).click();
	await page.getByRole('button', { name: 'Erase everything' }).waitFor();
	await page.evaluate(() => (window.__pinfold.store.failReads = null));
	await page.getByRole('button', { name: 'Try again' }).click();
	await heading(page, HOME);
	await close();
});

const LOOKS = [
	{ theme: 'light', textScale: 1 }, { theme: 'light', textScale: 2 }, { theme: 'dark', textScale: 1 },
	{ theme: 'dark', textScale: 2 }, { theme: 'black', textScale: 1 }, { theme: 'black', textScale: 2 }
];
const shots = process.env.PINFOLD_SHOTS;

test.each(LOOKS)('$theme at $textScale x text: axe, control sizes, nothing wider than the screen', async ({ theme, textScale }) => {
	const look = [setting('theme', theme)];
	const opened: { name: string; open: () => Promise<{ page: Page; close(): Promise<void> }>; ready: string }[] = [
		{ name: 'welcome', open: () => open('/', { ...FRESH, store: look }, { textScale }), ready: 'Find pictures you love, ad free' },
		{ name: 'topics', open: () => open('/welcome?step=topics', { store: look }, { textScale }), ready: 'What do you like?' },
		{ name: 'incoming', open: () => open('/', { store: look }, { textScale }), ready: HOME },
		{ name: 'instance', open: () => open('/', { store: [...look, setting('onboarded', true)], route: { config: null, blocked: 'damaged' } }, { textScale }), ready: HOME },
		{ name: 'missing', open: () => open('/nowhere', { store: look }, { textScale }), ready: "This page doesn't exist." },
		{ name: 'storage', open: () => withOld({}, { store: look }, failing('failReads', 'STORAGE_ERROR'), { textScale, colorScheme: theme === 'light' ? 'light' : 'dark' }), ready: "Pinfold can't open your library" },
		{ name: 'move', open: () => withOld({ 'pinfold-favorites': JSON.stringify(oldPins(8)), 'pinfold-collages': JSON.stringify([{ id: 'a', name: 'Kitchen', pins: oldPins(2) }]) }, FRESH, failing('failWrites', 'STORAGE_FULL'), { textScale, colorScheme: theme === 'light' ? 'light' : 'dark' }), ready: "Your library isn't moved yet" }
	];
	for (const { name, open: start, ready } of opened) {
		const { page, close } = await start();
		await page.getByText(ready).first().waitFor();
		if (name === 'incoming') await send(page, { kind: 'text', value: 'small garden paths' });
		if (name === 'topics') for (const t of ['nature', 'baking']) await page.getByRole('button', { name: t }).click();
		if (name === 'incoming' || name === 'instance') await page.getByRole('dialog').waitFor();
		await page.waitForTimeout(name === 'move' ? 1500 : 600);
		if (shots) await page.screenshot({ path: `${shots}/${name}-${theme}-${textScale}.png` });
		await page.evaluate(AXE);
		const found = await page.evaluate(async () => {
			const { axe } = window as unknown as { axe: { run(o: object): Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> } };
			const small = [...document.querySelectorAll('button, a[href], [role=switch]')].filter((e) => {
				const r = e.getBoundingClientRect();
				return !e.closest('[inert]') && r.width > 0 && (r.width < 47.5 || r.height < 47.5);
			});
			return [
				...(await axe.run({ resultTypes: ['violations'] })).violations.map((v) => `${v.id}: ${v.nodes[0].html}`),
				...small.map((e) => `small: ${e.outerHTML.slice(0, 120)}`),
				...(document.documentElement.scrollWidth > innerWidth ? [`${document.documentElement.scrollWidth} px wide`] : [])
			];
		});
		expect(found, name).toEqual([]);
		await close();
	}
});
