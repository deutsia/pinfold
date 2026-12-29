import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Pin } from '../../src/lib/api/types.ts';
import type { FakeSeed } from '../../src/lib/native/fake/control.ts';
import type { Op } from '../../src/lib/native/index.ts';
import { startHarness, type Harness, type OpenOptions } from '../harness/browser.ts';
import { drawnPin, seed, visit } from '../feed/screens.ts';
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
/** The row with the bar, or Off when the switch says so. Neither when the user has to choose. */
const inUse = async (page: Page) => {
	const rows = await page.locator('[data-screen="settings-instance"] [aria-pressed="true"] .title').allInnerTexts();
	return rows.length === 0 && (await page.getByRole('switch', { name: 'Use an instance', checked: false }).count()) === 1 ? ['Off'] : rows;
};
const router = (page: Page, now: object) => page.evaluate((now) => Object.assign(window.__pinfold.router, now), now);
const sheetOf = (page: Page) => page.locator('[role=dialog], [role=alertdialog]');
const answer = (page: Page, name: string) => sheetOf(page).getByRole('button', { name, exact: true }).click();
const closed = (page: Page) => sheetOf(page).waitFor({ state: 'detached' });
/** Types an address of the user's own and uses it. */
async function typeIn(page: Page, address: string) {
	await page.getByRole('button', { name: 'Another instance' }).click();
	await page.getByRole('textbox', { name: 'Address' }).fill(address);
	await answer(page, 'Use this instance');
}

test('a switch turns it off and on again; turning an instance off asks, and it stays in the list', async () => {
	const { page, click, says, problems, close } = await open('/settings/privacy', I2P);
	await expect.poll(() => note(page)).toMatch(/through name\.i2p\..*not your internet address/);
	await page.goto(app.origin + INSTANCE);
	await page.getByText("On. Pinterest doesn't see your internet address.").waitFor();
	expect(await inUse(page)).toEqual(['name.i2p']);
	await click('Use an instance', 'switch');
	expect(await sheetOf(page).innerText()).toMatch(/Pinterest will then see your searches and your internet address/);
	await answer(page, 'Cancel');
	await closed(page);
	expect(await inUse(page)).toEqual(['name.i2p']);
	await click('Use an instance', 'switch');
	await answer(page, 'Turn off');
	await says('Instance turned off');
	expect(await inUse(page)).toEqual(['Off']);
	await closed(page);
	await click('Use an instance', 'switch');
	expect(await sheetOf(page).innerText()).toMatch(/Use name\.i2p\?[\s\S]*not your internet address\. Needs an I2P app/);
	await answer(page, 'Use it');
	await says('Now using name.i2p');
	expect(await inUse(page)).toEqual(['name.i2p']);
	expect(problems).toEqual([]);
	await close();
});

test('before the first instance is asked anything, it is said who sees what and what stops working', async () => {
	const { page, click, says, close } = await open(INSTANCE, {}, [...FULL, setting('hideShopping', true)]);
	await router(page, { testCode: 'ROUTE_DOWN' });
	await click('bn.opnxng.com');
	const text = await sheetOf(page).innerText();
	expect(text).toMatch(/Pinterest won't see your internet address\. The people who run bn\.opnxng\.com will see it instead, and your searches\.[\s\S]*Until you turn it off:/);
	expect(await sheetOf(page).locator('li').allInnerTexts()).toEqual([
		"Boards, people, videos and Pinterest links don't work", 'The 2 people and boards you follow are paused', 'AI pictures and products can show up'
	]);
	await answer(page, 'Cancel');
	await closed(page);
	// Not asked: the reason would be there.
	expect([await inUse(page), await page.getByText('No answer').count()]).toEqual([['Off'], 0]);
	await router(page, { testCode: null });
	await click('bn.opnxng.com');
	await answer(page, 'Use it');
	await says('Now using bn.opnxng.com');
	await closed(page);
	// Nothing more stops working when another one is used.
	await click('binternet.ducks.party');
	expect(await sheetOf(page).innerText()).toMatch(/can see your searches and your internet address(?![\s\S]*Until you turn it off)/);
	await close();
});

test('only what the user follows and hides is named as a loss', async () => {
	const { page, click, close } = await open(INSTANCE, {}, [setting('hideAi', false), FULL.find((op) => op.k === 'person:birch')!]);
	await click('bn.opnxng.com');
	expect(await sheetOf(page).innerText()).toMatch(/You get nothing new from Birch(?![\s\S]*(AI pictures|Products))/);
	await close();
});

test('addresses kept by older versions are in the list, and none is lost', async () => {
	const urls = ['two', 'one'].map((n) => `https://${n}.example.org`);
	const { page, says, stored, close } = await open(INSTANCE, {}, [setting('instance', 'https://last.example.org'), setting('instances', urls)]);
	for (const name of ['one', 'two', 'last']) await page.getByRole('button', { name: `Remove ${name}.example.org` }).waitFor();
	expect(await inUse(page)).toEqual(['Off']);
	await typeIn(page, 'new.example.org');
	await says('Now using new.example.org');
	expect(await stored('instances')).toEqual([...urls, 'https://last.example.org', 'https://new.example.org']);
	await page.reload();
	for (const name of ['one', 'two', 'last']) await page.getByRole('button', { name: `Remove ${name}.example.org` }).waitFor();
	await close();
});

test('no address is dropped for a new one: a full list says so', async () => {
	const urls = (count: number) => Array.from({ length: count }, (_, i) => `https://n${i}.example.org`);
	const older = await open(INSTANCE, {}, [setting('instances', urls(20))]);
	await typeIn(older.page, 'new.example.org');
	await older.says('Now using new.example.org');
	expect(await older.stored('instances')).toEqual([...urls(20), 'https://new.example.org']);
	await older.close();
	const { page, says, stored, close } = await open(INSTANCE, {}, [setting('instances', urls(50))]);
	await typeIn(page, 'new.example.org');
	await page.getByRole('alert').getByText(/no room for more/).waitFor();
	expect(await stored('instances')).toEqual(urls(50));
	// One that is there already needs no room.
	await page.getByRole('textbox', { name: 'Address' }).fill('n7.example.org');
	await answer(page, 'Use this instance');
	await says('Now using n7.example.org');
	expect(await stored('instances')).toEqual(urls(50));
	await close();
});

test('what happens to a typed address is in sight, also with large text', async () => {
	const { page, close } = await open(INSTANCE, {}, [setting('instances', ['https://one.example.org'])], { textScale: 2 });
	const inSight = async (name: string) => {
		const button = page.getByRole('button', { name, exact: true });
		await button.waitFor();
		await expect.poll(async () => {
			const box = await button.boundingBox();
			return box !== null && box.y > 0 && box.y + box.height <= page.viewportSize()!.height;
		}).toBe(true);
	};
	await router(page, { testCode: 'ROUTE_DOWN', delayMs: 1000 });
	await typeIn(page, 'two.example.org');
	await closed(page);
	await inSight('Stop');
	await inSight('Change address');
	await close();
});

test('removing an address works at once and can be undone; the one in use has no Remove', async () => {
	const urls = ['one', 'two', 'three'].map((n) => `https://${n}.example.org`);
	const { page, click, says, stored, problems, close } = await open(INSTANCE, { config: { mode: 'instance', base: urls[0] } }, [setting('instances', urls)]);
	expect(await page.getByRole('button', { name: 'Remove one.example.org' }).count()).toBe(0);
	await click('Remove two.example.org');
	await says('Removed two.example.org');
	expect(await stored('instances')).toEqual([urls[0], urls[2]]);
	await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
	await expect.poll(() => stored('instances')).toEqual(urls);
	expect(await inUse(page)).toEqual(['one.example.org']);
	expect(problems).toEqual([]);
	await close();
});

test('from I2P an open instance is neither asked nor used without one question', async () => {
	const { page, click, says, close } = await open(INSTANCE, I2P);
	await click('bn.opnxng.com');
	expect(await sheetOf(page).innerText()).toMatch(/Use bn\.opnxng\.com\?[\s\S]*can see your searches and your internet address/);
	await answer(page, 'Cancel');
	await closed(page);
	expect(await page.locator('.toast').count()).toBe(0);
	expect(await inUse(page)).toEqual(['name.i2p']);
	await click('bn.opnxng.com');
	await answer(page, 'Use it');
	await says('Now using bn.opnxng.com');
	expect(await inUse(page)).toEqual(['bn.opnxng.com']);
	await close();
});

test('while an address is typed, the sheet says who will see what', async () => {
	const { page, click, close } = await open(INSTANCE);
	await click('Another instance');
	const field = page.getByRole('textbox', { name: 'Address' });
	expect(await field.evaluate((f) => f === document.activeElement)).toBe(true);
	await field.fill('name.i2p');
	await page.getByText('but not your internet address. Needs an I2P app running on this phone.').waitFor();
	await field.fill('https://pics.example.org');
	await page.getByText('can see your searches and your internet address.').waitFor();
	expect(await page.getByText(/Needs an? .* running/).count()).toBe(0);
	await field.fill(`http://${'a'.repeat(56)}.onion`);
	await page.getByText(/Needs a Tor app/).waitFor();
	await close();
});

test('a bad address stays in the field with a reason, and nothing changes', async () => {
	const { page, says, stored, close } = await open(INSTANCE);
	const field = page.getByRole('textbox', { name: 'Address' });
	await typeIn(page, 'http://toolittle.onion');
	await page.getByRole('alert').getByText(/56 letters/).waitFor();
	expect(await field.inputValue()).toBe('http://toolittle.onion');
	expect(await field.evaluate((f) => f === document.activeElement)).toBe(true);
	expect(await stored('instances')).toBeUndefined();
	await field.fill('pics.example.org');
	expect(await page.getByRole('alert').count()).toBe(0);
	await field.press('Enter');
	await says('Now using pics.example.org');
	expect(await inUse(page)).toEqual(['pics.example.org']);
	await close();
});

test('an address that does not answer can be tried again, corrected or removed', async () => {
	const { page, click, says, stored, close } = await open(INSTANCE);
	await router(page, { testCode: 'ROUTE_DOWN' });
	await typeIn(page, 'pcis.example.org');
	const row = page.getByRole('button', { name: /^pcis\.example\.org/ });
	await row.getByText('No answer. The instance may be down.').waitFor();
	expect(await inUse(page)).toEqual(['Off']);
	await closed(page);
	await router(page, { delayMs: 400 });
	await click('Try again');
	await row.getByText(/^Checking/).waitFor();
	await row.getByText('No answer. The instance may be down.').waitFor();
	await router(page, { testCode: null, delayMs: 0 });
	await click('Change address');
	expect(await page.getByRole('textbox', { name: 'Address' }).inputValue()).toBe('https://pcis.example.org');
	await page.getByRole('textbox', { name: 'Address' }).fill('pics.example.org');
	await answer(page, 'Use this instance');
	await says('Now using pics.example.org');
	expect(await stored('instances')).toEqual(['https://pics.example.org']);
	expect(await row.count()).toBe(0);
	await close();
});

test('after an address was corrected, the switch offers the corrected one, not another of the list', async () => {
	const [one, two] = ['https://one.example.org', 'https://two.example.org'];
	const { page, click, stored, close } = await open(INSTANCE, {}, [setting('instances', [one, two]), setting('instance', one)]);
	await router(page, { testCode: 'ROUTE_DOWN' });
	await click('Use an instance', 'switch');
	await answer(page, 'Use it');
	await closed(page);
	await click('Change address');
	await page.getByRole('textbox', { name: 'Address' }).fill('uno.example.org');
	await answer(page, 'Use this instance');
	await closed(page);
	await page.getByRole('button', { name: /^uno\.example\.org/ }).getByText('No answer. The instance may be down.').waitFor();
	expect([await stored('instances'), await stored('instance')]).toEqual([['https://uno.example.org', two], 'https://uno.example.org']);
	expect(await inUse(page)).toEqual(['Off']);
	await click('Use an instance', 'switch');
	await sheetOf(page).getByText('Use uno.example.org?').waitFor();
	await close();
});

test('Stop ends a check, and an answer that comes later changes nothing', async () => {
	const { page, click, close } = await open(INSTANCE);
	await router(page, { delayMs: 400 });
	await click('bn.opnxng.com');
	await answer(page, 'Use it');
	await closed(page);
	await click('Stop');
	await page.waitForTimeout(600);
	expect([await inUse(page), await page.locator('.toast').count(), await page.getByText(/^Checking/).count()]).toEqual([['Off'], 0, 0]);
	await close();
});

test('a check goes on when the page is left, and says how it ended', async () => {
	const { page, click, says, close } = await open('/settings');
	const back = () => click('Go back');
	const start = async () => {
		await click(/^Binternet instance/, 'link');
		await click('bn.opnxng.com');
		await answer(page, 'Use it');
		await closed(page);
		await back();
	};
	await router(page, { testCode: 'ROUTE_DOWN', delayMs: 1200 });
	await start();
	await page.getByRole('link', { name: /^Binternet instance Checking/ }).waitFor();
	await says("That instance couldn't be used. Nothing was changed.");
	await page.getByRole('link', { name: /^Binternet instance Off/ }).waitFor();
	await page.locator('.toast').getByRole('button', { name: 'Show' }).click();
	await page.getByText('No answer. The instance may be down.').waitFor();
	expect(await inUse(page)).toEqual(['Off']);
	await back();
	await router(page, { testCode: null });
	await start();
	await says('Now using bn.opnxng.com');
	await page.getByRole('link', { name: /^Binternet instance bn\.opnxng\.com/ }).waitFor();
	await close();
});

test('the check mark stays on the instance in use while another is tried, and when that one does not answer', async () => {
	const { page, click, says, close } = await open(INSTANCE, { config: { mode: 'instance', base: 'https://bn.opnxng.com' } });
	const other = page.getByRole('button', { name: /^binternet\.ducks\.party/ });
	await router(page, { testCode: 'ROUTE_DOWN', delayMs: 400 });
	await other.click();
	await answer(page, 'Use it');
	await other.getByText(/^Checking/).waitFor();
	expect(await inUse(page)).toEqual(['bn.opnxng.com']);
	await other.getByText('No answer. The instance may be down.').waitFor();
	expect(await inUse(page)).toEqual(['bn.opnxng.com']);
	await router(page, { testCode: null, delayMs: 0 });
	await click('Try again');
	await says('Now using binternet.ducks.party');
	expect(await inUse(page)).toEqual(['binternet.ducks.party']);
	await close();
});

test('a setting that no longer works: the screens say so, nothing is ticked, and both ways out say who sees what', async () => {
	const lost = { config: null, blocked: 'damaged' } as const;
	const { page, close } = await open('/settings/privacy', lost);
	await expect.poll(() => note(page)).toMatch(/no longer works\. Pictures are paused until you choose/);
	await close();
	const without = await open(INSTANCE, lost);
	await without.page.getByText('The way you used before no longer works. Pick an instance, or tap Use Pinterest.').waitFor();
	expect(await inUse(without.page)).toEqual([]);
	await without.click('Use Pinterest');
	expect(await sheetOf(without.page).innerText()).toMatch(/Use Pinfold without an instance\?[\s\S]*Pinterest will then see/);
	await answer(without.page, 'Use Pinterest');
	await without.says('Now using Pinterest');
	expect(await inUse(without.page)).toEqual(['Off']);
	await without.close();
	const other = await open(INSTANCE, lost);
	await other.click('bn.opnxng.com');
	await answer(other.page, 'Use it');
	await other.says(/^Now using/);
	expect(await inUse(other.page)).toEqual(['bn.opnxng.com']);
	await other.close();
});

test('with an instance on, people and boards that are followed are paused, not broken', async () => {
	const { page, problems, close } = await open('/', { config: { mode: 'instance', base: 'https://pics.example.org' } }, [setting('onboarded', true), ...FULL]);
	await page.locator('[data-pin]').first().waitFor();
	expect(await page.getByText(/didn't load/).count()).toBe(0);
	await page.getByRole('link', { name: 'Edit', exact: true }).click();
	await expect.poll(() => page.getByText('Paused while an instance is on').count()).toBe(2);
	expect(await page.locator('main .problem').count()).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

test('Following says so right after an instance is turned on, before Home has asked it anything', async () => {
	const { page, click, says, close } = await open('/settings', {}, FULL);
	await click(/^Binternet instance/, 'link');
	await click('bn.opnxng.com');
	await answer(page, 'Use it');
	await says('Now using bn.opnxng.com');
	await click('Go back');
	await click(/^Following/, 'link');
	await page.getByText('Paused while an instance is on').first().waitFor();
	expect(await page.getByText('Paused while an instance is on').count()).toBe(2);
	await close();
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

test('Recently viewed comes back the way it was chosen: only until Pinfold closes', async () => {
	const { page, click, stored, close } = await open('/settings/privacy', {}, [setting('history', 'session'), setting('historyDays', 7)]);
	await page.getByText('Forgotten when Pinfold closes').waitFor();
	await click('Recently viewed', 'switch');
	await expect.poll(() => stored('history')).toBe('off');
	await visit(page, '/library/recent');
	await page.getByText(/listed here until Pinfold closes/).waitFor();
	await click('Turn on');
	await expect.poll(() => stored('history')).toBe('session');
	await visit(page, '/settings/privacy');
	await click('Recently viewed', 'switch');
	await expect.poll(() => stored('history')).toBe('off');
	await click('Recently viewed', 'switch');
	await expect.poll(() => stored('history')).toBe('session');
	await page.getByText('Forgotten when Pinfold closes').waitFor();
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

test('before Android 13 app lock hides Pinfold in recent apps too, says that it blocks screenshots, and gives the choice back', async () => {
	const { page, click, stored, close } = await open('/settings');
	await page.evaluate(() => (window.__pinfold.device.sdk = 32));
	await visit(page, '/settings/privacy');
	const hide = page.getByRole('switch', { name: 'Hide in recent apps' });
	const now = async () => [await hide.getAttribute('aria-checked'), await hide.isDisabled()];
	await page.getByText('Also blocks screenshots', { exact: true }).waitFor();
	expect(await page.getByRole('switch', { name: 'Block screenshots' }).count()).toBe(0);
	if ((await now())[0] === 'true') await click('Hide in recent apps', 'switch');
	await expect.poll(now).toEqual(['false', false]);

	await click('App lock', 'switch');
	await expect.poll(now).toEqual(['true', true]);
	await page.getByText('Always, while app lock is on. Also blocks screenshots.').waitFor();
	expect(await stored('hideInRecents')).toBe(false);

	await click('App lock', 'switch');
	await expect.poll(now).toEqual(['false', false]);
	await page.getByText('Also blocks screenshots', { exact: true }).waitFor();
	await close();
});

test('erase lists what goes and asks once; a failure is told', async () => {
	const { page, click, says, calls, close } = await open('/settings/privacy', {}, FULL);
	await click('Erase everything');
	const sheet = page.getByRole('alertdialog');
	expect(await sheet.innerText()).toMatch(/collections[\s\S]*Recently viewed[\s\S]*instance[\s\S]*downloaded/);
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

test('only Android 12 and later are told about the button Add link', async () => {
	const { page, close } = await open('/settings');
	await page.getByText(/tap Add link/).waitFor();
	await page.evaluate(() => (window.__pinfold.device.sdk = 30));
	await visit(page, '/settings/privacy');
	await visit(page, '/settings');
	await page.getByRole('button', { name: 'Open Pinterest links in Pinfold' }).waitFor();
	await expect.poll(() => page.getByText(/tap Add link/).count()).toBe(0);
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
	for (let i = 0; i < 2; i++) await page.getByRole('main').getByRole('button', { name: /^Stop hiding/ }).last().click();
	await page.locator('.toast').getByText('2 pictures can appear again').waitFor();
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
	{ name: 'instance-ask', path: INSTANCE, store: FULL, act: button(/^bn\.opnxng/) },
	{
		name: 'instance-checking', path: INSTANCE, act: async (p) => {
			await router(p, { delayMs: 60_000 });
			await button(/^I2P instance/)(p);
			await answer(p, 'Use it');
		}
	},
	{
		name: 'instance-down', path: INSTANCE, act: async (p) => {
			await router(p, { testCode: 'ROUTE_DOWN' });
			await typeIn(p, 'pics.example.org');
		}
	},
	{ name: 'instance-on', path: INSTANCE, route: { config: { mode: 'instance', base: 'https://bn.opnxng.com' } } },
	{ name: 'instance-other', path: INSTANCE, route: I2P, act: button(/^bn\.opnxng/) },
	{ name: 'instance-question', path: INSTANCE, route: I2P, act: (p) => p.getByRole('switch').click() },
	{ name: 'instance-type', path: INSTANCE, store: FULL, act: button(/^Another instance/) },
	{ name: 'instance-bad', path: INSTANCE, act: (p) => typeIn(p, 'http://a.onion') },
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

test('it is always said where pictures come from, also when an instance could not be used', async () => {
	const { page, click, close } = await open(INSTANCE);
	const off = 'Off. Searches and pictures come straight from Pinterest.';
	await page.getByText(off, { exact: true }).waitFor();
	await router(page, { testCode: 'BAD_CONTENT' });
	await click('bn.opnxng.com');
	await answer(page, 'Use it');
	await page.locator('.one', { hasText: 'bn.opnxng.com' }).getByText(off).waitFor();
	await page.goto(app.origin + '/search/results?q=cups');
	await page.locator('[data-pin]').first().waitFor();
	expect(await page.getByText(/^Pictures from/).count()).toBe(0);
	await close();

	const on = await open(INSTANCE, { config: { mode: 'instance', base: 'https://pics.example.org' } });
	await router(on.page, { testCode: 'BAD_CONTENT' });
	await on.click('bn.opnxng.com');
	await answer(on.page, 'Use it');
	await on.page.locator('.one', { hasText: 'bn.opnxng.com' }).getByText('Still using pics.example.org.').waitFor();
	for (const path of ['/', '/search/results?q=cups']) {
		await on.page.goto(app.origin + path);
		await on.page.getByRole('link', { name: 'Pictures from pics.example.org' }).waitFor();
	}
	await on.page.getByRole('link', { name: 'Pictures from pics.example.org' }).click();
	await on.page.getByText("On. Pinterest doesn't see your internet address.").waitFor();
	expect(await inUse(on.page)).toEqual(['pics.example.org']);
	await on.close();
});

test('the switch offers the newest address of the user, waits for the check, and stops it', async () => {
	const { page, click, says, close } = await open(INSTANCE, {}, [setting('instances', ['https://one.example.org', 'https://two.example.org'])]);
	const on = page.getByRole('switch', { name: 'Use an instance', checked: true });
	await router(page, { delayMs: 500 });
	await click('Use an instance', 'switch');
	await sheetOf(page).getByText('Use two.example.org?').waitFor();
	await answer(page, 'Use it');
	await on.waitFor();
	await closed(page);
	await on.click();
	await page.waitForTimeout(700);
	expect([await inUse(page), await page.locator('.toast').count()]).toEqual([['Off'], 0]);
	await click('Use an instance', 'switch');
	await answer(page, 'Use it');
	await says('Now using two.example.org');
	expect(await inUse(page)).toEqual(['two.example.org']);
	// The bar is in the colour of the user's choice.
	expect(await page.locator('.one.used .main').evaluate((e) => getComputedStyle(e).backgroundColor))
		.toBe(await on.locator('.track').evaluate((e) => getComputedStyle(e).backgroundColor));
	await close();
});

const PICS = { config: { mode: 'instance', base: 'https://pics.example.org' } } satisfies Route;
const bar = (page: Page) => page.locator('.one.used');
const asked = (page: Page) => page.evaluate(() => [window.__pinfold.router.requests.length, window.__pinfold.router.tested.length]);

test('the bar says whether the instance works by what was asked for anyway, and a tap checks it again', async () => {
	const { page, click, problems, close } = await open('/', PICS, [setting('onboarded', true)]);
	await page.locator('[data-pin]').first().waitFor();
	// Home first gets what it needs by itself.
	let count = 0;
	await expect.poll(async () => count === (count = (await asked(page))[0]) && count > 0, { interval: 700, timeout: 8000 }).toBe(true);
	const toPage = () => page.getByRole('link', { name: 'Pictures from pics.example.org' }).click();
	await toPage();
	await bar(page).getByText('Working', { exact: true }).waitFor();
	await page.waitForTimeout(700);
	const before = await asked(page);
	expect(before).toEqual([count, 0]);
	await router(page, { testCode: 'ROUTE_DOWN', delayMs: 300 });
	await bar(page).getByRole('button', { name: /^pics/ }).click();
	await bar(page).getByText(/^Checking/).waitFor();
	expect(await sheetOf(page).count()).toBe(0);
	await bar(page).getByText('No answer. The instance may be down.').waitFor();
	await page.getByText("On, but pics.example.org isn't working right now. Pick another one, or try again.").waitFor();
	expect(await asked(page)).toEqual([before[0], 1]);
	// Never turned off by itself.
	expect(await inUse(page)).toEqual(['pics.example.org']);
	await click('Go back');
	await page.locator('[data-screen="settings-instance"]').waitFor({ state: 'detached' });
	// Home shows what it had, and the bar still knows.
	await toPage();
	await bar(page).getByText('Not answering. Tap to try again.').waitFor();
	await router(page, { testCode: 'NO_PICTURES' });
	await bar(page).getByRole('button', { name: /^pics/ }).click();
	await bar(page).getByText("It finds pictures, but can't send them right now.").waitFor();
	await router(page, { testCode: null });
	await bar(page).getByRole('button', { name: /^pics/ }).click();
	await bar(page).getByText('Working', { exact: true }).waitFor();
	expect(await page.locator('.toast').count()).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

test('after too many requests the bar says to wait, and tapping it asks nothing', async () => {
	const { page, close } = await open(INSTANCE, PICS);
	const tap = () => bar(page).getByRole('button', { name: /^pics/ }).click();
	await router(page, { testCode: 'TOO_MANY' });
	await tap();
	await bar(page).getByText('It gets too many requests right now. Try again in a minute.').waitFor();
	for (let i = 0; i < 3; i++) await tap();
	expect(await asked(page)).toEqual([0, 1]);
	await close();
});

test('after an error of the instance in use, quick taps wait a few seconds, and nothing is said about what it may be', async () => {
	const { page, close } = await open(INSTANCE, PICS);
	const tap = () => bar(page).getByRole('button', { name: /^pics/ }).click();
	await router(page, { testCode: 'BAD_CONTENT' });
	await tap();
	await bar(page).getByText('Not answering. Tap to try again.').waitFor();
	await router(page, { testCode: null });
	await tap();
	await bar(page).getByText(/^Checking/).waitFor();
	await page.waitForTimeout(1500);
	expect(await asked(page)).toEqual([0, 1]);
	await bar(page).getByText('Working', { exact: true }).waitFor();
	expect(await asked(page)).toEqual([0, 2]);
	await close();
});

test('while the first instance is checked, that is said once', async () => {
	const { page, click, close } = await open(INSTANCE);
	await router(page, { delayMs: 1500 });
	await click('Use an instance', 'switch');
	await answer(page, 'Use it');
	await closed(page);
	await page.getByRole('switch', { checked: true }).getByText(/^Checking/).waitFor();
	expect(await page.locator('.list .sub').getByText(/^Checking/).count()).toBe(0);
	await close();
});

test('pictures from the phone say nothing about the instance', async () => {
	const saved = [1, 2, 3, 4].map((n) => drawnPin(n));
	const { page, close } = await app.open(INSTANCE, { seed: seed({ route: PICS, saved }) });
	await page.route('**/_pf/**', async (r) => {
		await new Promise((done) => setTimeout(done, 200));
		await r.fallback();
	});
	await visit(page, '/library');
	await page.locator('img.shown').nth(2).waitFor();
	await visit(page, INSTANCE);
	await bar(page).waitFor();
	expect(await bar(page).getByText('Working').count()).toBe(0);
	await close();
});

test('a phone without a connection says nothing about the instance', async () => {
	const { page, close } = await open(INSTANCE, PICS);
	await router(page, { testCode: 'OFFLINE' });
	await bar(page).getByRole('button', { name: /^pics/ }).click();
	await bar(page).getByText('This phone is offline.').waitFor();
	await page.getByText("On. Pinterest doesn't see your internet address.").waitFor();
	await close();
});

test.each([1, 2])('the instance in use comes first, and the list stays where it is when another one is picked, text size %i', async (textScale) => {
	const { page, says, close } = await open(INSTANCE, PICS, [setting('instances', ['https://pics.example.org'])], { textScale });
	const names = () => page.locator('.list .title').allInnerTexts();
	const order = ['pics.example.org', 'bn.opnxng.com', 'binternet.ducks.party', 'I2P instance'];
	expect(await names()).toEqual(order);
	// The longest words the switch has.
	await router(page, { testCode: 'ROUTE_DOWN' });
	await bar(page).getByRole('button', { name: /^pics/ }).click();
	await page.getByText(/^On, but/).waitFor();
	const other = page.getByRole('button', { name: /^binternet\.ducks/ });
	const top = async () => (await other.boundingBox())!.y;
	await router(page, { testCode: null, delayMs: 400 });
	await other.click();
	await answer(page, 'Use it');
	await closed(page);
	await other.getByText(/^Checking/).waitFor();
	const before = await top();
	await says('Now using binternet.ducks.party');
	await bar(page).getByText('Working', { exact: true }).waitFor();
	expect([await names(), await top()]).toEqual([order, before]);
	await close();
	const later = await open(INSTANCE, { config: { mode: 'instance', base: 'https://binternet.ducks.party' } });
	expect((await later.page.locator('.list .title').allInnerTexts())[0]).toBe('binternet.ducks.party');
	await later.close();
});

test('an instance that cannot send pictures is not turned on', async () => {
	const { page, click, close } = await open(INSTANCE, PICS);
	await router(page, { testCode: 'NO_PICTURES' });
	await click('bn.opnxng.com');
	await answer(page, 'Use it');
	await page.getByText("It finds pictures, but can't send them right now. Still using pics.example.org.").waitFor();
	expect(await inUse(page)).toEqual(['pics.example.org']);
	expect(await page.locator('.toast').count()).toBe(0);
	await close();
});

test('the switch offers the instance that was used last, also after a restart', async () => {
	const own = ['https://pics.example.org', 'https://newer.example.org'];
	const first = await open(INSTANCE, {}, [setting('instances', own)]);
	await first.click('bn.opnxng.com');
	await answer(first.page, 'Use it');
	await first.says('Now using bn.opnxng.com');
	await expect.poll(() => first.stored('instance')).toBe('https://bn.opnxng.com');
	await first.close();
	// Turned on by a version that did not remember it yet.
	const older = await open(INSTANCE, PICS, [setting('instances', own)]);
	await older.click('Use an instance', 'switch');
	await answer(older.page, 'Turn off');
	await older.says('Instance turned off');
	await expect.poll(() => older.stored('instance')).toBe(own[0]);
	await older.close();
	const { page, click, says, stored, close } = await open(INSTANCE, {}, [setting('instances', own), setting('instance', own[0])]);
	expect((await page.locator('.list .title').allInnerTexts())[0]).toBe('pics.example.org');
	await click('Use an instance', 'switch');
	await sheetOf(page).getByText('Use pics.example.org?').waitFor();
	await answer(page, 'Cancel');
	await closed(page);
	// One that was removed is not offered.
	await click('Remove pics.example.org');
	await says('Removed pics.example.org');
	expect(await stored('instance')).toBe('');
	await click('Use an instance', 'switch');
	await sheetOf(page).getByText('Use newer.example.org?').waitFor();
	await close();
});
