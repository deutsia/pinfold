import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { FakeSeed } from '../../src/lib/native/fake/control.ts';
import type { Incoming, Op } from '../../src/lib/native/index.ts';
import { drawnPictures } from '../ui/art.ts';
import { startHarness, type Harness, type OpenOptions } from '../harness/browser.ts';

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const FRESH: FakeSeed = { route: { config: null, blocked: 'unset' } };
const setting = (k: string, v: unknown): Op => ({ ns: 'setting', k, v: JSON.stringify(v) });
/** The name of the first screen while nothing is followed. */
const HOME = 'Explore';
const USED: FakeSeed = { store: [setting('onboarded', true)] };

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
/** What Android sends for the back button and the back gesture. */
const nativeBack = (page: Page) =>
	page.evaluate(() => {
		const { App } = (window as unknown as { Capacitor: { Plugins: Record<string, { notifyListeners(e: string, d: object): void }> } }).Capacitor.Plugins;
		App.notifyListeners('backButton', { canGoBack: true });
	});
const tab = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name }).click();
const active = (page: Page) => page.locator('nav [aria-current]').innerText();
const send = (page: Page, i: Incoming) => page.evaluate((i) => window.__pinfold.device.emitIncoming(i), i);
const requests = (page: Page) => page.evaluate(() => window.__pinfold.router.requests.length);
/** Requests for what a link leads to. Home loads its own pictures meanwhile. */
const lookups = (page: Page) =>
	page.evaluate(() => window.__pinfold.router.requests.filter((r) => r.kind !== 'api' || /\/PinResource\//.test(r.url)).length);

const open = (path: string, seed: FakeSeed, options: OpenOptions = {}) => app.open(path, { seed, ...options });

test('first run: every address leads to the welcome screen, no request is made, and Start leads to Home', async () => {
	const { page, problems, close } = await open('/pin/123', FRESH);
	const media: string[] = [];
	page.on('request', (r) => r.url().includes('/_pf/') && media.push(r.url()));
	await heading(page, 'Pictures, without an account.');
	expect(await at(page)).toBe('/welcome');
	expect(await page.getByRole('navigation').count()).toBe(0);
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

	await page.getByRole('switch').click();
	await page.getByRole('button', { name: 'Start' }).click();
	await heading(page, 'What do you like?');
	await page.getByRole('button', { name: 'recipes' }).click();
	await page.getByRole('button', { name: 'tattoos' }).click();
	await page.getByRole('button', { name: 'tattoos' }).click();
	expect(await page.getByRole('button', { name: 'recipes' }).getAttribute('aria-pressed')).toBe('true');
	await page.getByRole('button', { name: 'Continue with 1' }).click();
	await heading(page, 'Home');
	const { setting: kept, follow: followed } = await page.evaluate(() => window.__pinfold.store.dump());
	expect(kept).toMatchObject({ onboarded: 'true', history: '"keep"', recentSearches: 'true' });
	expect(Object.keys(followed)).toEqual(['topic:recipes']);
	// What another app sent meanwhile was kept until now.
	await page.getByRole('dialog', { name: 'Open this pin?' }).waitFor();
	expect(problems).toEqual([]);
	await close();
});

test('first run: an instance can be turned on first, and Start keeps it', async () => {
	const { page, close } = await open('/', FRESH);
	await page.getByRole('button', { name: 'Use a Binternet instance' }).click();
	await arrive(page, '/settings/instance');
	await page.getByRole('switch', { name: 'Use an instance' }).click();
	await page.locator('.toast').getByText(/^Now using proxyrr4qm….*b32\.i2p$/).waitFor();
	await page.evaluate(() => history.back());
	await arrive(page, '/welcome');
	await page.getByRole('button', { name: 'Start' }).click();
	await heading(page, 'What do you like?');
	// Back shows the first page again, and from there Back leaves the app.
	await nativeBack(page);
	await heading(page, 'Pictures, without an account.');
	await page.getByRole('button', { name: 'Start' }).click();
	await page.getByRole('button', { name: 'Skip' }).click();
	await heading(page, HOME);
	await nativeBack(page);
	await page.waitForTimeout(200);
	expect(await at(page)).toBe('/');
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

test('a screen comes back at the place it was left, with and without its own history slot', async () => {
	const { page, close } = await open('/', USED);
	await heading(page, HOME);
	await page.addStyleTag({ content: 'main { min-height: 4000px }' });
	await page.evaluate(() => scrollTo(0, 900));
	await follow(page, '/person/anna');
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

test('the active place goes to its first screen; settings and pins have no bar', async () => {
	const { page, close } = await open('/', USED);
	await heading(page, HOME);
	await follow(page, '/pin/1');
	expect(await page.getByRole('navigation').count()).toBe(0);
	await follow(page, '/person/anna');
	await tab(page, 'Home');
	await arrive(page, '/');
	await follow(page, '/settings');
	expect(await page.getByRole('navigation').count()).toBe(0);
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

test('links from other apps are shown before anything happens; Back closes the preview', async () => {
	const { page, problems, close } = await open('/', USED);
	await heading(page, HOME);
	await send(page, { kind: 'text', value: 'Look at https://www.pinterest.com/pin/123456/' });
	const sheet = page.getByRole('dialog');
	await sheet.getByText('Pin 123456').waitFor();
	expect([await at(page), await lookups(page)]).toEqual(['/', 0]);
	await nativeBack(page);
	await sheet.waitFor({ state: 'detached' });
	expect(await at(page)).toBe('/');

	await send(page, { kind: 'text', value: 'https://pin.it/abc123' });
	await sheet.getByText('Look up this link?').waitFor();
	await page.waitForTimeout(100);
	expect(await lookups(page)).toBe(0);
	await page.evaluate(() => (window.__pinfold.router.failWith = 'ROUTE_DOWN'));
	await sheet.getByRole('button', { name: 'Look up' }).click();
	await sheet.getByRole('alert').waitFor();
	await page.evaluate(() => (window.__pinfold.router.failWith = null));
	await sheet.getByRole('button', { name: 'Try again' }).click();
	await sheet.getByRole('button', { name: 'Open' }).click();
	await arrive(page, '/pin/23292123068924021');
	expect(await page.evaluate(() => window.__pinfold.router.requests.filter((r) => r.kind === 'short-link').length)).toBe(2);
	await nativeBack(page);
	await arrive(page, '/');

	await send(page, { kind: 'link', value: 'pinfold://import/aB3x' });
	await arrive(page, '/import?code=aB3x');
	await send(page, { kind: 'link', value: 'pinfold://other' });
	await page.getByText('Pinfold cannot open this link.').first().waitFor();
	expect(await at(page)).toBe('/import?code=aB3x');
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
	await heading(page, 'Pictures, without an account.');
	await close();
});

test('an address the app does not have', async () => {
	const { page, close } = await open('/nowhere', USED);
	await heading(page, 'There is nothing here');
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
	const sheet = page.getByRole('dialog', { name: 'Pinterest or an instance?' });
	await sheet.getByText('The instance you used no longer works.').waitFor();
	await send(page, { kind: 'text', value: 'https://www.pinterest.com/pin/1/' });
	expect(await page.getByRole('dialog').count()).toBe(1);
	await page.keyboard.press('Escape');
	await page.getByRole('dialog', { name: 'Open this pin?' }).waitFor();
	expect(await lookups(page)).toBe(0);
	await close();
});

test('one tap goes on without an instance, or leads to picking another', async () => {
	const { page, close } = await open('/', { ...USED, route: { config: null, blocked: 'damaged' } });
	const sheet = page.getByRole('dialog', { name: 'Pinterest or an instance?' });
	await sheet.getByText(/Your saved instance setting no longer works\..*Pinterest itself, which then sees your internet address/).waitFor();
	await sheet.getByRole('button', { name: 'Pick another instance' }).click();
	await arrive(page, '/settings/instance');
	await page.reload();
	await page.getByRole('button', { name: 'Go on without' }).waitFor();
	await page.goBack();
	await sheet.getByRole('button', { name: 'Use Pinterest' }).click();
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
	const sheet = page.getByRole('dialog', { name: 'Some old data could not be read' });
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
	await heading(page, 'Your library is not moved yet');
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
	expect(await page.getByRole('heading', { level: 1 }).innerText()).toBe('Pinfold cannot read its storage');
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
		{ name: 'welcome', open: () => open('/', { ...FRESH, store: look }, { textScale }), ready: 'Pictures, without an account.' },
		{ name: 'topics', open: () => open('/welcome?step=topics', { store: look }, { textScale }), ready: 'What do you like?' },
		{ name: 'incoming', open: () => open('/', { store: look }, { textScale }), ready: HOME },
		{ name: 'instance', open: () => open('/', { store: [...look, setting('onboarded', true)], route: { config: null, blocked: 'damaged' } }, { textScale }), ready: HOME },
		{ name: 'missing', open: () => open('/nowhere', { store: look }, { textScale }), ready: 'There is nothing here' },
		{ name: 'storage', open: () => withOld({}, { store: look }, failing('failReads', 'STORAGE_ERROR'), { textScale, colorScheme: theme === 'light' ? 'light' : 'dark' }), ready: 'Pinfold cannot read its storage' },
		{ name: 'move', open: () => withOld({ 'pinfold-favorites': JSON.stringify(oldPins(8)), 'pinfold-collages': JSON.stringify([{ id: 'a', name: 'Kitchen', pins: oldPins(2) }]) }, FRESH, failing('failWrites', 'STORAGE_FULL'), { textScale, colorScheme: theme === 'light' ? 'light' : 'dark' }), ready: 'Your library is not moved yet' }
	];
	for (const { name, open: start, ready } of opened) {
		const { page, close } = await start();
		await page.getByText(ready).first().waitFor();
		if (name === 'incoming') await send(page, { kind: 'text', value: 'https://pin.it/abc123' });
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
