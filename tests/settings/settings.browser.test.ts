import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Pin } from '../../src/lib/api/types.ts';
import type { FakeSeed } from '../../src/lib/native/fake/control.ts';
import type { Op } from '../../src/lib/native/index.ts';
import { startHarness, type Harness, type OpenOptions } from '../harness/browser.ts';
import { drawnPictures } from '../ui/art.ts';

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
/** PINFOLD_SHOTS=folder keeps screenshots of every screen. */
const SHOTS = process.env.PINFOLD_SHOTS ?? '';
const DAY = 86_400_000;

let app: Harness;
beforeAll(async () => {
	if (SHOTS) mkdirSync(SHOTS, { recursive: true });
	app = await startHarness();
});
afterAll(() => app?.close());

type Route = NonNullable<FakeSeed['route']>;
const setting = (k: string, v: unknown): Op => ({ ns: 'setting', k, v: JSON.stringify(v) });
const row = (ns: Op['ns'], k: string, order: number, value: unknown): Op => ({ ns, k, v: JSON.stringify({ order, value }) });
const TITLES = ['Tulips in a stoneware jug', 'Evening ridge', 'Cup from above', 'Three towers'];
function pin(n: number): Pin {
	const size = (w: number) => ({ url: `https://i.pinimg.com/${w}x/aa/bb/cc/sample${n}.jpg`, w, h: Math.round(w * 1.25) });
	return {
		id: String(700_000_000_000 + n), title: TITLES[n % TITLES.length], description: '', alt: '',
		image: { sizes: [size(236), size(474)], original: null }, slides: [], gif: null, video: null, color: '#d9d3b8',
		link: null, board: null, author: { username: 'alder', name: 'Studio Alder', avatar: null }, createdAt: null,
		aiMarked: false, shopping: false, tags: []
	};
}
const viewed = (n: number, daysAgo: number) => row('history', pin(n).id, Date.now() - daysAgo * DAY, pin(n));

const FULL: Op[] = [
	setting('history', 'keep'), setting('recentSearches', true),
	viewed(1, 0), viewed(2, 3), viewed(3, 20),
	row('recent', 'linen shirts', 2, 'linen shirts'), row('recent', 'film posters', 1, 'film posters'),
	row('follow', 'topic:ceramics', 5, { kind: 'topic', key: 'topic:ceramics', topic: { id: null, name: 'ceramics' }, addedAt: 1 }),
	row('follow', 'topic:film posters', 4, { kind: 'topic', key: 'topic:film posters', topic: { id: null, name: 'film posters' }, addedAt: 1 }),
	row('follow', 'board:alder/spring-table', 3, {
		kind: 'board', key: 'board:alder/spring-table', board: { id: '1', name: 'Spring table', username: 'alder', slug: 'spring-table' }, addedAt: 1
	}),
	row('follow', 'person:birch', 2, { kind: 'person', key: 'person:birch', person: { username: 'birch', name: 'Birch', avatar: null }, addedAt: 1 }),
	row('hidden', 'person:oak', 3, { kind: 'person', person: { username: 'oak', name: 'Oak & Sons', avatar: null } }),
	row('hidden', `pin:${pin(4).id}`, 2, { kind: 'pin', pin: pin(4) }),
	row('hidden', `pin:${pin(6).id}`, 1, { kind: 'pin', pin: pin(6) }),
	row('pin', pin(8).id, 1, pin(8))
];

async function open(path: string, route: Route = {}, store: Op[] = [], options: OpenOptions = {}) {
	const o = await app.open(path, { ...options, seed: { route, store } });
	await drawnPictures(o.page);
	await o.page.locator('h1').first().waitFor();
	const stored = async (k: string) => {
		const raw = await o.page.evaluate((k) => window.__pinfold.store.dump().setting[k], k);
		return raw === undefined ? undefined : JSON.parse(raw);
	};
	const calls = (method: string) => o.page.evaluate((m) => window.__pinfold.device.calls.filter((c) => c.method === m).map((c) => c.args), method);
	const says = (text: string | RegExp) => o.page.locator('.toast').getByText(text).waitFor();
	const click = (name: string | RegExp, role: 'button' | 'switch' | 'radio' | 'link' = 'button') =>
		o.page.getByRole(role, { name, exact: typeof name === 'string' }).click();
	return { ...o, stored, calls, says, click };
}
const note = (page: Page) => page.locator('.note').innerText();
const TOR = { config: { mode: 'tor', port: 9050 } } satisfies Route;

test('choosing Direct after Tor asks; Cancel changes nothing; a test of Direct is not offered before', async () => {
	const { page, click, says, problems, close } = await open('/settings/privacy', TOR);
	await expect.poll(() => note(page)).toMatch(/through Tor/);
	await click(/^Route/, 'link');
	await page.getByText('In use now').waitFor();
	await click(/^Direct/, 'radio');
	await page.getByRole('button', { name: 'Use direct connection' }).waitFor();
	expect(await page.getByRole('button', { name: 'Test', exact: true }).count()).toBe(0);
	await click('Use direct connection');
	const sheet = page.getByRole('alertdialog');
	expect(await sheet.innerText()).toMatch(/From now on Pinterest sees your internet address/);
	await sheet.getByRole('button', { name: 'Cancel' }).click();
	await sheet.waitFor({ state: 'detached' });
	await page.goBack();
	await expect.poll(() => note(page)).toMatch(/through Tor/);

	await click(/^Route/, 'link');
	await click(/^Direct/, 'radio');
	await click('Use direct connection');
	await sheet.getByRole('button', { name: 'Use direct connection' }).click();
	await says('Now in use: Direct');
	await page.getByRole('button', { name: 'Test', exact: true }).waitFor();
	await page.goBack();
	await expect.poll(() => note(page)).toMatch(/from your own internet address/);
	expect(problems).toEqual([]);
	await close();
});

test('from Tor, a proxy or web instance is neither used nor tested without a question', async () => {
	const { page, click, says, close } = await open('/settings/privacy/route', TOR);
	await click(/^Binternet instance/, 'radio');
	await click(/bn\.opnxng\.com/);
	await click('Test');
	const sheet = page.getByRole('alertdialog');
	expect(await sheet.innerText()).toMatch(/shows your internet address to the operator of bn\.opnxng\.com/);
	await sheet.getByRole('button', { name: 'Cancel' }).click();
	await sheet.waitFor({ state: 'detached' });
	expect(await page.getByText(/It works/).count()).toBe(0);
	await click('Use this instance');
	expect(await sheet.innerText()).toMatch(/the operator of bn\.opnxng\.com sees your internet address/);
	await sheet.getByRole('button', { name: 'Use this connection' }).click();
	await says(/Now in use: bn\.opnxng\.com/);
	await click('Test');
	await page.getByText(/It works\. The instance answered/).waitFor();
	await close();
});

test('a bad address stays in the field with a reason, and the old route stays in use', async () => {
	const { page, click, close } = await open('/settings/privacy/route', TOR);
	await click(/^Binternet instance/, 'radio');
	const field = page.getByLabel('Address', { exact: true });
	await field.fill('http://toolittle.onion');
	await click('Use this instance');
	await page.getByRole('alert').getByText(/56 letters/).waitFor();
	expect(await field.inputValue()).toBe('http://toolittle.onion');
	expect(await field.evaluate((f) => f === document.activeElement)).toBe(true);
	await click('Test');
	await page.getByRole('alert').getByText(/56 letters/).waitFor();
	expect(await page.getByText('In use', { exact: true }).locator('xpath=ancestor::button').innerText()).toMatch(/^Tor/);

	await click(/^Proxy/, 'radio');
	await page.getByLabel('Name or number').fill('socks5://10.0.0.1');
	await page.getByLabel('Port').fill('99999');
	await click('Use this proxy');
	await page.getByRole('alert').getByText('A number from 1 to 65535').waitFor();
	await page.getByLabel('Port').fill('1080');
	await click('Use this proxy');
	await page.getByRole('alertdialog').getByRole('button', { name: 'Use this connection' }).click();
	await page.getByRole('alert').getByText(/Only a name or number/).waitFor();
	expect(await page.getByLabel('Name or number').inputValue()).toBe('socks5://10.0.0.1');
	await close();
});

test('a test names what is wrong, and a late result is not shown for changed fields', async () => {
	const { page, click, close } = await open('/settings/privacy/route', TOR);
	await page.evaluate(() => (window.__pinfold.router.testCode = 'ROUTE_DOWN'));
	await click('Test');
	await page.getByText(/Is a Tor app running, with port 9050/).waitFor();
	await page.evaluate(() => Object.assign(window.__pinfold.router, { testCode: null, delayMs: 400 }));
	await click('Test');
	await page.getByLabel('Port').fill('9150');
	await page.waitForTimeout(600);
	expect(await page.getByText(/It works/).count()).toBe(0);
	await click('Use Tor');
	await page.locator('.toast').getByText('Now in use: Tor, port 9150').waitFor();
	await close();
});

test('without a route the screens say that nothing is sent, and Direct needs no second question', async () => {
	const { page, click, says, close } = await open('/settings/privacy', { config: null, blocked: 'unset' });
	await expect.poll(() => note(page)).toMatch(/sends nothing until you choose one/);
	await click(/^Route/, 'link');
	await page.getByText(/sends nothing until you choose one/).waitFor();
	expect(await page.getByRole('radio', { checked: true }).count()).toBe(0);
	await click(/^Direct/, 'radio');
	await click('Use direct connection');
	await says('Now in use: Direct');
	await close();

	const lost = await open('/settings/privacy/route', { config: null, blocked: 'damaged' });
	await lost.click(/^Direct/, 'radio');
	await lost.click('Use direct connection');
	await lost.page.getByRole('alertdialog').getByText(/Pinterest sees your internet address/).waitFor();
	await lost.close();
});

test('radio groups work with the arrow keys, also one inside the other', async () => {
	const { page, close } = await open('/settings/privacy/route', TOR);
	const checked = () => page.getByRole('radio', { checked: true }).allInnerTexts();
	await page.getByRole('radio', { name: /^Tor/ }).focus();
	await page.keyboard.press('ArrowDown');
	expect((await checked())[0]).toMatch(/^Proxy/);
	await page.getByRole('radio', { name: 'SOCKS5' }).focus();
	await page.keyboard.press('ArrowRight');
	expect(await checked()).toEqual([expect.stringMatching(/^Proxy/), 'HTTP']);
	await close();
});

test('history and searches: off deletes, but asks first; shorter keeps the newer ones', async () => {
	const { page, click, stored, close } = await open('/settings/privacy', {}, FULL);
	const kept = () => page.evaluate(() => Object.keys(window.__pinfold.store.dump().history).length);
	const sheet = page.getByRole('alertdialog');
	await click('7 days', 'radio');
	expect(await sheet.innerText()).toMatch(/1 older picture/);
	await sheet.getByRole('button', { name: 'Delete older history' }).click();
	await expect.poll(kept).toBe(2);
	expect(await stored('historyDays')).toBe(7);

	// At once, while the first question is still sliding away: the second one must work all the same.
	await click('Keep viewing history', 'switch');
	await page.getByRole('alertdialog', { name: 'Stop keeping history?' }).getByRole('button', { name: 'Cancel' }).click();
	expect(await kept()).toBe(2);
	await expect.poll(() => sheet.count()).toBe(0);
	await click('Keep viewing history', 'switch');
	await sheet.getByRole('button', { name: 'Stop and delete history' }).click();
	await expect.poll(kept).toBe(0);
	expect(await stored('history')).toBe('off');
	await page.getByText('Off. Nothing is recorded').first().waitFor();
	await sheet.waitFor({ state: 'detached' });

	await click('Keep recent searches', 'switch');
	await sheet.getByRole('button', { name: 'Stop and delete searches' }).click();
	await expect.poll(() => page.evaluate(() => Object.keys(window.__pinfold.store.dump().recent).length)).toBe(0);
	expect(await stored('recentSearches')).toBe(false);
	await close();
});

test('a switch only moves when the phone and the store both took the change', async () => {
	const { page, click, says, stored, calls, close } = await open('/settings/privacy');
	const on = (name: string) => page.getByRole('switch', { name, exact: true }).getAttribute('aria-checked');
	await page.evaluate(() => (window.__pinfold.device.failWith = 'NOT_SUPPORTED'));
	await click('App lock', 'switch');
	await says(/First set a screen lock/);
	expect([await on('App lock'), await stored('appLock')]).toEqual(['false', undefined]);
	await page.evaluate(() => (window.__pinfold.device.failWith = null));
	await click('App lock', 'switch');
	await expect.poll(() => on('App lock')).toBe('true');
	expect(await page.getByRole('switch', { name: 'Hide in recent apps' }).isDisabled()).toBe(true);
	await click('App lock', 'switch');
	await expect.poll(() => on('App lock')).toBe('false');

	await click('Block screenshots', 'switch');
	await expect.poll(() => on('Block screenshots')).toBe('true');
	expect((await calls('setWindowPrivacy')).at(-1)).toEqual({ hideInRecents: true, blockScreenshots: true });

	// The store fails after the phone was changed: the phone goes back too.
	await page.evaluate(() => (window.__pinfold.store.failWrites = 'STORAGE_FULL'));
	await click('Block screenshots', 'switch');
	await says(/storage is full/);
	expect(await on('Block screenshots')).toBe('true');
	expect((await calls('setWindowPrivacy')).at(-1)).toEqual({ hideInRecents: true, blockScreenshots: true });
	await close();
});

test('erase lists what goes and asks once; a failure is told', async () => {
	const { page, click, says, calls, close } = await open('/settings/privacy', {}, FULL);
	await click('Erase everything');
	const sheet = page.getByRole('alertdialog');
	expect(await sheet.innerText()).toMatch(/collections[\s\S]*History[\s\S]*connection[\s\S]*gallery/);
	expect(await calls('eraseAll')).toEqual([]);
	await page.evaluate(() => (window.__pinfold.device.failWith = 'IO'));
	await sheet.getByRole('button', { name: 'Erase everything' }).click();
	await says(/Not erased/);
	expect(await sheet.count()).toBe(1);
	await page.evaluate(() => (window.__pinfold.device.failWith = null));
	await sheet.getByRole('button', { name: 'Erase everything' }).click();
	await page.waitForURL((u) => u.pathname !== '/settings/privacy');
	await close();
});

test('appearance changes at once and Reset touches nothing else', async () => {
	const { page, click, says, stored, problems, close } = await open('/settings', {}, [setting('hideAi', true)]);
	const look = () => page.evaluate(() => ({ ...document.documentElement.dataset }) as Record<string, string>);
	await click('Black', 'radio');
	await click('Sea', 'radio');
	await click('Large', 'radio');
	await click('Less motion', 'switch');
	await expect.poll(look).toMatchObject({ theme: 'black', accent: 'sea', motion: 'reduced' });
	expect(await stored('tileSize')).toBe('large');
	await click('Reset appearance');
	await page.getByRole('alertdialog').getByRole('button', { name: 'Reset appearance' }).click();
	await says('Appearance reset');
	expect(await look()).toMatchObject({ theme: 'system', accent: 'rose' });
	expect(await stored('hideAi')).toBe(true);
	await page.evaluate(() => (window.__pinfold.store.failWrites = 'STORAGE_ERROR'));
	await click('Dark', 'radio');
	await says(/Not changed/);
	expect((await look()).theme).toBe('system');
	expect(problems).toEqual([]);
	await close();
});

test('a backup is saved, and one that is opened shows its content before anything is added', async () => {
	const { page, click, says, calls, close } = await open('/settings', {}, FULL);
	await click(/^Save a backup/);
	await says('File saved');
	const [{ name, text }] = (await calls('exportFile')) as { name: string; text: string }[];
	expect(name).toMatch(/^pinfold-backup-.*\.pinfold\.json$/);

	const load = (t: string | null) => page.evaluate((t) => void (window.__pinfold.device.importText = t), t);
	const file = JSON.parse(text);
	file.pins.push({ pin: pin(9), rank: 1 }, { pin: { id: 'x' }, rank: 1 });
	await load(JSON.stringify(file));
	await click(/^Open a backup/);
	const sheet = page.getByRole('dialog');
	expect(await sheet.innerText()).toMatch(/2 pictures, 1 already in your library[\s\S]*1 entry left out/);
	const pins = () => page.evaluate(() => Object.keys(window.__pinfold.store.dump().pin).length);
	expect(await pins()).toBe(1);
	await sheet.getByRole('button', { name: 'Add' }).click();
	await says('Added');
	expect(await pins()).toBe(2);
	await sheet.waitFor({ state: 'detached' });

	await load('{"hello":1}');
	await click(/^Open a backup/);
	await says('This is not a Pinfold file.');
	await load(null);
	await click(/^Open a backup/);
	expect(await sheet.count()).toBe(0);
	await close();
});

test('storage for pictures: a limit and a way to empty it', async () => {
	const { page, click, stored, close } = await open('/settings');
	await click(/^Loaded pictures/);
	const sheet = page.getByRole('dialog');
	expect(await sheet.innerText()).toMatch(/deleted each time Pinfold starts/);
	await click('Keep none', 'radio');
	await expect.poll(() => stored('cacheMb')).toBe(0);
	expect(await sheet.innerText()).toMatch(/Right now none are kept/);
	await close();
});

test('following: topics and links are added, stopped, and Undo puts them back in place', async () => {
	const { page, click, says, problems, close } = await open('/settings/following', {}, FULL);
	const names = () => page.locator('main .title').allInnerTexts();
	expect(await names()).toEqual(['ceramics', 'film posters', 'Spring table', 'Birch']);
	await click('Stop following ceramics');
	await expect.poll(names).toEqual(['film posters', 'Spring table', 'Birch']);
	await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
	await expect.poll(names).toEqual(['ceramics', 'film posters', 'Spring table', 'Birch']);
	const field = page.getByLabel(/Topic, or link/);
	await field.fill('https://www.pinterest.com/willow/small-gardens/');
	await click('Follow');
	await says('Following small gardens');
	await field.fill('Ceramics ');
	await click('Follow');
	await page.getByRole('alert').getByText('You follow this already.').waitFor();
	await field.fill('https://example.com/');
	await click('Follow');
	await page.getByRole('alert').getByText(/Only links of boards/).waitFor();
	expect(problems).toEqual([]);
	await close();
});

test('hidden people and pictures come back, with Undo', async () => {
	const { page, click, close } = await open('/settings/hidden', {}, FULL);
	const kept = () => page.evaluate(() => Object.keys(window.__pinfold.store.dump().hidden).length);
	await click('Stop hiding Oak & Sons');
	await expect.poll(kept).toBe(2);
	await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
	await expect.poll(kept).toBe(3);
	await close();
});

test('About asks before it opens a website, unless that is turned off', async () => {
	const { page, click, calls, close } = await open('/settings/about');
	await page.getByText('0.0.0-fake').waitFor();
	await click(/^Source code/);
	await page.getByRole('dialog').getByText('Open this website?').waitFor();
	expect(await calls('openExternal')).toEqual([]);
	await close();
	const direct = await open('/settings/about', {}, [setting('askBeforeOpening', false)]);
	await direct.click(/^Source code/);
	await expect.poll(() => direct.calls('openExternal')).toEqual([{ url: 'https://github.com/deutsia/pinfold' }]);
	await direct.close();
});

interface View { name: string; path: string; route?: Route; store?: Op[]; act?: (page: Page) => Promise<unknown> }
const radio = (name: RegExp) => (page: Page) => page.getByRole('radio', { name }).click();
const button = (name: RegExp) => (page: Page) => page.getByRole('button', { name }).click();
const VIEWS: View[] = [
	{ name: 'settings', path: '/settings', store: FULL },
	{ name: 'storage', path: '/settings', act: button(/^Loaded pictures/) },
	{ name: 'privacy', path: '/settings/privacy' },
	{ name: 'privacy-tor', path: '/settings/privacy', route: TOR, store: FULL },
	{ name: 'erase', path: '/settings/privacy', act: button(/^Erase/) },
	{ name: 'route-unset', path: '/settings/privacy/route', route: { config: null, blocked: 'unset' } },
	{ name: 'route-direct', path: '/settings/privacy/route' },
	{ name: 'route-tor', path: '/settings/privacy/route', route: TOR },
	{ name: 'route-proxy', path: '/settings/privacy/route', act: async (p) => { await radio(/^Proxy/)(p); await button(/^Use this/)(p); } },
	{ name: 'route-instance', path: '/settings/privacy/route', act: async (p) => { await radio(/^Binternet/)(p); await button(/opnxng/)(p); await button(/^Test/)(p); } },
	{ name: 'limits', path: '/settings/privacy/limits', store: FULL },
	{ name: 'following', path: '/settings/following', store: FULL },
	{ name: 'hidden', path: '/settings/hidden', store: FULL },
	{ name: 'hidden-empty', path: '/settings/hidden' },
	{ name: 'about', path: '/settings/about' },
	{ name: 'licenses', path: '/settings/about/licenses', act: button(/^Svelte/) },
	{ name: 'donate', path: '/settings/donate' }
];

test.each(['light', 'dark', 'black'].flatMap((theme) => [1, 2].map((textScale) => ({ theme, textScale }))))(
	'$theme at $textScale x text: axe, control sizes, nothing wider than the screen',
	async ({ theme, textScale }) => {
		const queue = [...VIEWS];
		const found: string[] = [];
		const work = async () => {
			for (let view = queue.shift(); view; view = queue.shift()) {
				const { name, path, route, store = [], act } = view;
				const { page, problems, close } = await open(path, route, [...store, setting('theme', theme), setting('reduceMotion', true)], { textScale });
				await act?.(page);
				await page.waitForTimeout(350);
				if (SHOTS) {
					await page.evaluate(() => scrollTo(0, 0));
					const layer = (await page.locator('[role=dialog], [role=alertdialog]').count()) > 0;
					await page.screenshot({ path: `${SHOTS}/${name}-${theme}-${textScale}.png`, fullPage: !layer });
				}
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
