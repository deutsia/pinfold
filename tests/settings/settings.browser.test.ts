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
const note = (page: Page) => page.locator('.sees').innerText();
const I2P = { config: { mode: 'instance', base: 'http://name.i2p' } } satisfies Route;
const INSTANCE = '/settings/instance';
/** The rows with a check. */
const inUse = (page: Page) => page.locator('.known [aria-pressed="true"] .title').allInnerTexts();
const isOn = (page: Page) => page.getByRole('switch', { name: 'Use an instance' }).getAttribute('aria-checked');

test('turning a hidden instance off asks once; Cancel changes nothing; the address is still there afterwards', async () => {
	const { page, click, says, stored, problems, close } = await open('/settings/privacy', I2P);
	await expect.poll(() => note(page)).toMatch(/through name\.i2p\..*not your internet address/);
	await page.goto(app.origin + INSTANCE);
	await click('Use an instance', 'switch');
	const sheet = page.getByRole('alertdialog');
	expect(await sheet.innerText()).toMatch(/Pinterest will then see your internet address/);
	await sheet.getByRole('button', { name: 'Cancel' }).click();
	await sheet.waitFor({ state: 'detached' });
	expect(await isOn(page)).toBe('true');
	await click('Use an instance', 'switch');
	await sheet.getByRole('button', { name: 'Turn off' }).click();
	await says('Instance turned off');
	expect(await isOn(page)).toBe('false');
	await expect.poll(() => stored('instance')).toBe('http://name.i2p');
	await click('Use an instance', 'switch');
	await says('Now using name.i2p');
	expect(problems).toEqual([]);
	await close();
});

test('the last instance has no check while it is off, and the switch turns it on again', async () => {
	const { page, click, says, close } = await open(INSTANCE, {}, [setting('instance', 'https://pics.example.org')]);
	expect(await page.getByRole('button', { name: /^pics\.example\.org/ }).getAttribute('aria-pressed')).toBe('false');
	expect(await isOn(page)).toBe('false');
	await click('Use an instance', 'switch');
	await says('Now using pics.example.org');
	expect(await inUse(page)).toEqual(['pics.example.org']);
	await close();
});

test('several addresses can be added without turning one on, then picked and removed', async () => {
	const { page, click, says, stored, problems, close } = await open(INSTANCE);
	const field = page.getByLabel('Or type another address');
	for (const name of ['one', 'two', 'three']) {
		await field.fill(`${name}.example.org`);
		await click('Add to list');
		await page.getByRole('button', { name: `Remove ${name}.example.org` }).waitFor();
		expect(await field.inputValue()).toBe('');
		await says('Added. Tap it to use it.');
		expect(await inUse(page)).toEqual([]);
	}
	expect(await isOn(page)).toBe('false');
	expect(await stored('instances')).toEqual(['three', 'two', 'one'].map((n) => `https://${n}.example.org`));
	await field.fill('http://nowhere.example.org');
	await click('Add to list');
	await page.getByRole('alert').getByText(/must start with https/).waitFor();
	await click(/^two\.example\.org/);
	await says('Now using two.example.org');
	expect([await isOn(page), await inUse(page)]).toEqual(['true', ['two.example.org']]);
	await field.fill('four.example.org');
	await click('Add to list');
	await page.getByRole('button', { name: 'Remove four.example.org' }).waitFor();
	expect(await inUse(page)).toEqual(['two.example.org']);
	await click('Remove four.example.org');
	expect(await page.getByRole('button', { name: 'Remove two.example.org' }).count()).toBe(0);
	await click('Remove one.example.org');
	await expect.poll(() => stored('instances')).toEqual(['https://three.example.org', 'https://two.example.org']);
	expect(problems).toEqual([]);
	await close();
});

test('from I2P an open instance is neither asked nor used without one question', async () => {
	const { page, click, says, close } = await open(INSTANCE, I2P);
	await click(/bn\.opnxng\.com/);
	const sheet = page.getByRole('alertdialog');
	expect(await sheet.innerText()).toMatch(/Use bn\.opnxng\.com\?[\s\S]*will then see your internet address/);
	await sheet.getByRole('button', { name: 'Cancel' }).click();
	await sheet.waitFor({ state: 'detached' });
	expect(await page.locator('.toast').count()).toBe(0);
	expect(await inUse(page)).toEqual(['name.i2p']);
	await click(/bn\.opnxng\.com/);
	await sheet.getByRole('button', { name: 'Use it' }).click();
	await says('Now using bn.opnxng.com');
	expect(await inUse(page)).toEqual(['bn.opnxng.com']);
	await close();
});

test('what an address needs is said only for I2P and Tor', async () => {
	const { page, close } = await open(INSTANCE);
	const field = page.getByLabel('Or type another address');
	expect(await field.inputValue()).toBe('');
	await field.fill('name.i2p');
	await page.getByText('Needs an I2P app running on this phone.').waitFor();
	await field.fill('https://pics.example.org');
	await page.getByText('can see your searches and your internet address.').waitFor();
	expect(await page.getByText(/^Needs .* running/).count()).toBe(0);
	await field.fill(`http://${'a'.repeat(56)}.onion`);
	await page.getByText(/Needs a Tor app/).waitFor();
	await close();
});

test('a bad address stays in the field with a reason, and nothing changes', async () => {
	const { page, click, close } = await open(INSTANCE);
	const field = page.getByLabel('Or type another address');
	await field.fill('http://toolittle.onion');
	await click('Use an instance', 'switch');
	await page.getByRole('alert').getByText(/56 letters/).waitFor();
	expect(await field.inputValue()).toBe('http://toolittle.onion');
	expect(await field.evaluate((f) => f === document.activeElement)).toBe(true);
	expect(await isOn(page)).toBe('false');
	await field.fill('pics.example.org');
	expect(await page.getByRole('alert').count()).toBe(0);
	await click('Use an instance', 'switch');
	await expect.poll(() => isOn(page)).toBe('true');
	expect(await field.inputValue()).toBe('');
	expect(await page.getByRole('button', { name: /^pics\.example\.org/ }).getAttribute('aria-pressed')).toBe('true');
	await close();
});

test('an instance that does not answer stays off, with the reason; what comes too late changes nothing', async () => {
	const { page, click, close } = await open(INSTANCE);
	await page.evaluate(() => (window.__pinfold.router.testCode = 'ROUTE_DOWN'));
	await click('Use an instance', 'switch');
	await page.getByText('No answer. The instance may be down.').waitFor();
	expect(await isOn(page)).toBe('false');
	await page.evaluate(() => Object.assign(window.__pinfold.router, { testCode: null, delayMs: 400 }));
	await click('Use an instance', 'switch');
	await page.getByText(/^Checking/).waitFor();
	await page.getByLabel('Or type another address').fill('http://other.i2p');
	await page.waitForTimeout(600);
	expect([await isOn(page), await page.locator('.toast').count()]).toEqual(['false', 0]);
	await click('Use an instance', 'switch');
	await page.getByRole('button', { name: 'Go back' }).click();
	await page.waitForTimeout(600);
	expect(await page.locator('.toast').count()).toBe(0);
	await close();
});

test('the check stays on the instance in use while another is tried, and when that one does not answer', async () => {
	const { page, click, says, close } = await open(INSTANCE, { config: { mode: 'instance', base: 'https://bn.opnxng.com' } });
	const other = page.getByRole('button', { name: /^binternet\.ducks\.party/ });
	await page.evaluate(() => Object.assign(window.__pinfold.router, { testCode: 'ROUTE_DOWN', delayMs: 400 }));
	await other.click();
	await other.getByText(/^Checking/).waitFor();
	expect(await inUse(page)).toEqual(['bn.opnxng.com']);
	await other.getByText('No answer. The instance may be down.').waitFor();
	expect([await isOn(page), await inUse(page)]).toEqual(['true', ['bn.opnxng.com']]);
	await page.evaluate(() => Object.assign(window.__pinfold.router, { testCode: null, delayMs: 0 }));
	await click(/^binternet\.ducks\.party/);
	await says('Now using binternet.ducks.party');
	expect(await inUse(page)).toEqual(['binternet.ducks.party']);
	await close();
});

test('a setting that no longer works: the screens say so, and either way out is one tap', async () => {
	const lost = { config: null, blocked: 'damaged' } as const;
	const { page, close } = await open('/settings/privacy', lost);
	await expect.poll(() => note(page)).toMatch(/no longer works\. Pictures are paused until you choose/);
	await close();
	const without = await open(INSTANCE, lost);
	expect(await without.page.getByRole('switch').count()).toBe(0);
	await without.click('Use Pinterest');
	await without.says('Instance turned off');
	expect(await isOn(without.page)).toBe('false');
	await without.close();
	const other = await open(INSTANCE, lost);
	await other.click(/bn\.opnxng\.com/);
	await other.click('Use it');
	await other.says(/^Now using/);
	expect(await isOn(other.page)).toBe('true');
	await other.close();
});

test('radio groups work with the arrow keys', async () => {
	const { page, stored, close } = await open('/settings');
	await page.getByRole('radio', { name: 'System' }).focus();
	await page.keyboard.press('ArrowRight');
	await expect.poll(() => stored('theme')).toBe('light');
	expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe('Light');
	await close();
});

test('Recently viewed and searches: off and shorter work at once and can be undone', async () => {
	const { page, click, says, stored, close } = await open('/settings/privacy', {}, FULL);
	const count = (ns: 'history' | 'recent') => page.evaluate((ns) => Object.keys(window.__pinfold.store.dump()[ns]).length, ns);
	const kept = () => count('history');
	const undo = () => page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
	const closed = () => page.locator('[role=dialog], [role=alertdialog]').waitFor({ state: 'detached' });
	const choose = async (name: string) => {
		await click(/^How long/);
		await page.getByRole('dialog', { name: 'How long to keep them' }).getByRole('button', { name, exact: true }).click();
	};
	await choose('7 days');
	await says('Removed from Recently viewed');
	expect([await kept(), await stored('historyDays')]).toEqual([2, 7]);
	await undo();
	await expect.poll(kept).toBe(3);
	expect(await stored('historyDays')).toBe(30);
	await closed();

	// What goes when the app closes can't be brought back then, so this one asks.
	const sheet = page.getByRole('alertdialog');
	await choose('Until Pinfold closes');
	expect(await sheet.innerText()).toMatch(/3 pictures in Recently viewed are forgotten when Pinfold closes/);
	await sheet.getByRole('button', { name: 'Cancel' }).click();
	expect([await kept(), await stored('history')]).toEqual([3, 'keep']);
	await closed();
	await choose('Until Pinfold closes');
	await sheet.getByRole('button', { name: 'Forget them on closing' }).click();
	await expect.poll(kept).toBe(0);
	await closed();
	// They are still there until the app closes.
	await choose('30 days');
	await expect.poll(kept).toBe(3);
	await closed();

	await click('Recently viewed', 'switch');
	await says('Recently viewed is off and cleared');
	expect([await kept(), await stored('history')]).toEqual([0, 'off']);
	await page.getByText("Pictures you open aren't listed").waitFor();
	await undo();
	await expect.poll(kept).toBe(3);
	expect(await stored('history')).toBe('keep');

	await click('Recent searches', 'switch');
	await expect.poll(() => count('recent')).toBe(0);
	expect(await stored('recentSearches')).toBe(false);
	await undo();
	await expect.poll(() => count('recent')).toBe(2);
	expect(await stored('recentSearches')).toBe(true);

	// Off by mistake and straight on again: the way back stays.
	await click('Recently viewed', 'switch');
	await says('Recently viewed is off and cleared');
	await click('Recently viewed', 'switch');
	await says('Recently viewed is cleared');
	expect([await kept(), await stored('history')]).toEqual([0, 'keep']);
	await undo();
	await expect.poll(kept).toBe(3);

	await click('Recent searches', 'switch');
	await expect.poll(() => count('recent')).toBe(0);
	await click('Recent searches', 'switch');
	await expect.poll(() => stored('recentSearches')).toBe(true);
	await undo();
	await expect.poll(() => count('recent')).toBe(2);

	// Two changes in a row: one Undo takes both back.
	await choose('7 days');
	await expect.poll(kept).toBe(2);
	await closed();
	await click('Recently viewed', 'switch');
	await expect.poll(kept).toBe(0);
	await undo();
	await expect.poll(kept).toBe(3);
	expect([await stored('history'), await stored('historyDays')]).toEqual(['keep', 30]);
	await close();
});

test('a switch only moves when the phone and the store both took the change', async () => {
	const { page, click, says, stored, calls, close } = await open('/settings/privacy');
	const on = (name: string) => page.getByRole('switch', { name, exact: true }).getAttribute('aria-checked');
	await page.evaluate(() => (window.__pinfold.device.failWith = 'NOT_SUPPORTED'));
	await click('App lock', 'switch');
	await says(/Set a screen lock/);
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
	expect(await sheet.innerText()).toMatch(/collections[\s\S]*Recently viewed[\s\S]*instance[\s\S]*gallery/);
	expect(await calls('eraseAll')).toEqual([]);
	await page.evaluate(() => (window.__pinfold.device.failWith = 'IO'));
	await sheet.getByRole('button', { name: 'Erase everything' }).click();
	await says(/That didn't work/);
	expect(await sheet.count()).toBe(1);
	await page.evaluate(() => (window.__pinfold.device.failWith = null));
	await sheet.getByRole('button', { name: 'Erase everything' }).click();
	await page.waitForURL((u) => u.pathname !== '/settings/privacy');
	await close();
});

test('appearance changes at once', async () => {
	const { page, click, says, stored, calls, problems, close } = await open('/settings', {}, []);
	const look = () => page.evaluate(() => ({ ...document.documentElement.dataset }) as Record<string, string>);
	await click('Black', 'radio');
	await click('Sea', 'radio');
	await click('Large', 'radio');
	await click('Less motion', 'switch');
	await expect.poll(look).toMatchObject({ theme: 'black', accent: 'sea', motion: 'reduced' });
	// The window behind the bars gets the same colour, in the one form the phone reads.
	await expect.poll(async () => (await calls('setGround')).at(-1)).toEqual({ color: '#000000' });
	expect(await stored('tileSize')).toBe('large');
	await page.evaluate(() => (window.__pinfold.store.failWrites = 'STORAGE_ERROR'));
	await click('Dark', 'radio');
	await says(/Not changed/);
	expect((await look()).theme).toBe('black');
	expect(problems).toEqual([]);
	await close();
});

test('AI pictures are off and products on until the user changes that; an instance cannot tell them apart', async () => {
	const { page, click, stored, close } = await open('/settings');
	const on = (name: string) => page.getByRole('switch', { name }).getAttribute('aria-checked');
	expect([await on('Show AI pictures'), await on('Show products')]).toEqual(['false', 'true']);
	expect(await page.getByText(/always show while an instance is on/).count()).toBe(0);
	await click('Show AI pictures', 'switch');
	await expect.poll(() => stored('hideAi')).toBe(false);
	await click('Show products', 'switch');
	await expect.poll(() => stored('hideShopping')).toBe(true);
	expect([await on('Show AI pictures'), await on('Show products')]).toEqual(['true', 'false']);
	await close();
	const other = await open('/settings', I2P);
	await other.page.getByText(/always show while an instance is on/).waitFor();
	expect(await other.page.getByRole('switch', { name: 'Show products' }).count()).toBe(0);
	await other.close();
});

test('a backup is made on the page that also opens one, and its day is shown', async () => {
	const { page, click, says, stored, calls, close } = await open('/settings', {}, FULL);
	await click(/^Backup and import\s*No backup yet/, 'link');
	await click('Make a backup');
	await says('Backup saved');
	const [{ name, text }] = (await calls('exportFile')) as { name: string; text: string }[];
	expect(name).toMatch(/^pinfold-backup-.*\.pinfold\.json$/);
	expect(Object.keys(JSON.parse(text))).toEqual(expect.arrayContaining(['madeAt', 'pins']));
	expect(JSON.parse(text).settings).not.toHaveProperty('lastBackup');
	expect(await stored('lastBackup')).toBeGreaterThan(Date.now() - DAY);
	await page.getByText('Last backup: today').waitFor();
	await click('Send a copy');
	await expect.poll(async () => (await calls('shareFile')).length).toBe(1);
	// Opening one is the same page, see tests/library and tests/e2e.
	await page.getByRole('button', { name: 'Restore a backup' }).waitFor();
	await close();
});

test('loaded pictures: one switch keeps them, one tap clears them', async () => {
	const { page, click, says, stored, close } = await open('/settings');
	await page.evaluate(() => (window.__pinfold.router.cacheBytes = 12 * 1024 * 1024));
	await click(/^Privacy/, 'link');
	const box = page.getByRole('switch', { name: 'Keep pictures you browsed' });
	expect(await box.getAttribute('aria-checked')).toBe('false');
	await box.click();
	await expect.poll(() => stored('clearCacheOnStart')).toBe(false);
	await page.getByText('12 MB. What you saved stays.').waitFor();
	await click(/^Clear browsed pictures/);
	await says('12 MB cleared. What you saved is still here.');
	// Nothing is left to clear.
	await expect.poll(() => page.getByRole('button', { name: /^Clear browsed pictures/ }).count()).toBe(0);
	await close();
});

test('following: topics and links are added, stopped, and Undo puts them back in place', async () => {
	const { page, click, says, problems, close } = await open('/settings/following', {}, FULL);
	const names = () => page.locator('main .title').allInnerTexts();
	expect(await names()).toEqual(['Ceramics', 'Film posters', 'Spring table', 'Birch']);
	await click('Unfollow Ceramics');
	await click('Unfollow Spring table');
	// The rows stay, and one message counts them.
	await says('2 unfollowed');
	expect(await names()).toEqual(['Ceramics', 'Film posters', 'Spring table', 'Birch']);
	expect(await page.getByText('Not followed any more').count()).toBe(2);
	const kept = () => page.evaluate(() => Object.values(window.__pinfold.store.dump().follow)
		.map((v) => JSON.parse(v)).sort((a, b) => b.order - a.order).map(({ value }) => value.key));
	expect(await kept()).toEqual(['topic:film posters', 'person:birch']);
	await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
	const all = ['topic:ceramics', 'topic:film posters', 'board:alder/spring-table', 'person:birch'];
	await expect.poll(kept).toEqual(all);
	await click('Unfollow Film posters');
	await click('Follow Film posters');
	await expect.poll(kept).toEqual(all);
	const field = page.getByLabel('Topic, @name or Pinterest link');
	await field.fill('https://www.pinterest.com/someone/their-board/');
	await click('Follow');
	await says('New pictures from Example name will show up on Home');
	expect((await names())[0]).toBe('Example name');
	await page.evaluate(() => (window.__pinfold.router.reply = { status: 404, body: '{"resource_response":{"error":{"code":40}}}' }));
	await field.fill('@nobody');
	await click('Follow');
	await page.getByRole('alert').getByText('There is no @nobody on Pinterest.').waitFor();
	await field.fill('Ceramics ');
	await click('Follow');
	await page.getByRole('alert').getByText('You follow this already.').waitFor();
	await field.fill('https://example.com/');
	await click('Follow');
	await page.getByRole('alert').getByText(/only works with the Pinterest link/).waitFor();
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
	const unasked = await open('/settings/about', {}, [setting('askBeforeOpening', false)]);
	await unasked.click(/^Source code/);
	await expect.poll(() => unasked.calls('openExternal')).toEqual([{ url: 'https://github.com/deutsia/pinfold' }]);
	await unasked.close();
});

interface View { name: string; path: string; route?: Route; store?: Op[]; act?: (page: Page) => Promise<unknown> }
const button = (name: RegExp) => (page: Page) => page.getByRole('button', { name }).click();
const VIEWS: View[] = [
	{ name: 'settings', path: '/settings', store: FULL },
	{ name: 'settings-instance', path: '/settings', route: I2P },
	{ name: 'privacy', path: '/settings/privacy' },
	{ name: 'privacy-instance', path: '/settings/privacy', route: I2P, store: FULL },
	{ name: 'erase', path: '/settings/privacy', act: button(/^Erase/) },
	{ name: 'instance-off', path: INSTANCE },
	{
		name: 'instance-down', path: INSTANCE, act: async (p) => {
			await p.evaluate(() => void (window.__pinfold.router.testCode = 'ROUTE_DOWN'));
			await p.getByRole('switch').click();
		}
	},
	{ name: 'instance-on', path: INSTANCE, route: { config: { mode: 'instance', base: 'https://bn.opnxng.com' } } },
	{ name: 'instance-other', path: INSTANCE, route: I2P, act: button(/opnxng/) },
	{ name: 'instance-question', path: INSTANCE, route: I2P, act: (p) => p.getByRole('switch').click() },
	{ name: 'instance-bad', path: INSTANCE, act: async (p) => { await p.getByLabel('Or type another address').fill('http://a.onion'); await p.getByRole('switch').click(); } },
	{ name: 'instance-lost', path: INSTANCE, route: { config: null, blocked: 'retired-instance' } },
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
