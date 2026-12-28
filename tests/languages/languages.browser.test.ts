// Every screen in the two test languages: words that are not in the catalog, and layouts that break.
// PINFOLD_SHOTS=folder keeps the screenshots.
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Pin } from '../../src/lib/api/types.ts';
import type { FakeSeed } from '../../src/lib/native/fake/control.ts';
import type { Op } from '../../src/lib/native/store.ts';
import { drawnAnswers, drawnPin, seed, topic } from '../feed/screens.ts';
import { startHarness, type Harness } from '../harness/browser.ts';
import { SCREENS } from '../library/screens.ts';
import { drawnPictures } from '../ui/art.ts';

const SHOTS = process.env.PINFOLD_SHOTS ?? '';
const LANGUAGES = ['en-XA', 'ar-XB'] as const;

let app: Harness;
beforeAll(async () => {
	if (SHOTS) mkdirSync(SHOTS, { recursive: true });
	app = await startHarness();
});
afterAll(() => app?.close());

const pins = Array.from({ length: 30 }, (_, i) => drawnPin(i));
const row = (ns: Op['ns'], k: string, order: number, value: unknown): Op => ({ ns, k, v: JSON.stringify({ order, value }) });
const hidden: Op[] = [
	row('hidden', 'person:oak', 3, { kind: 'person', person: { username: 'oak', name: 'Oak & Sons', avatar: null } }),
	row('hidden', `pin:${pins[4].id}`, 2, { kind: 'pin', pin: pins[4] satisfies Pin })
];
const follows = [
	topic('recipes'), topic('ceramics'),
	{ kind: 'board' as const, key: 'board:alder/table', board: { id: '1', name: 'Spring table', username: 'alder', slug: 'table' }, addedAt: 1 },
	{ kind: 'person' as const, key: 'person:birch', person: { username: 'birch', name: 'Birch', avatar: null }, addedAt: 1 }
];
const used = seed({ settings: { onboarded: true }, follows, pins, recent: ['linen shirts'], saved: pins.slice(0, 5) });
const full: FakeSeed = { ...used, store: [...(used.store ?? []), ...hidden] };
const down = (p: Page) => p.evaluate(() => void (window.__pinfold.router.failWith = 'OFFLINE'));
const press = (p: Page, name: string | RegExp) => p.getByRole('button', { name }).first().click();
const sw = (p: Page, name: string) => p.getByRole('switch', { name }).click();

/** Opened in English, so that the steps can be written, and switched to the test language after them. */
const PLACES: [name: string, path: string, then?: (p: Page) => Promise<unknown>, seed?: FakeSeed][] = [
	['welcome', '/welcome', undefined, {}],
	['welcome-topics', '/welcome', (p) => press(p, 'Get started'), {}],
	['home', '/'],
	['home-nothing', '/', undefined, seed()],
	['home-menu', '/', (p) => p.getByRole('button', { name: /^Actions for/ }).first().evaluate((b) => (b as HTMLElement).click())],
	['search', '/search'],
	['results', '/search/results?q=tulips'],
	['results-boards', '/search/results?q=tulips&type=boards'],
	['results-people', '/search/results?q=tulips&type=people'],
	['results-down', '/search/results?q=other', down],
	['pin', '/pin/23292123068924021'],
	['pin-menu', '/pin/23292123068924021', (p) => press(p, 'More actions')],
	['pin-gone', '/pin/404'],
	['board', '/board/example_user/example-board'],
	['board-save', '/board/example_user/example-board', async (p) => {
		await press(p, /^Save all/);
		await p.getByText('fills up by itself').or(p.getByText(/^Saved \d/)).first().waitFor();
	}],
	['person', '/person/example_user'],
	['nowhere', '/no/such/place'],
	['settings', '/settings'],
	['settings-end', '/settings', (p) => p.evaluate(() => scrollTo(0, 99_999))],
	['privacy', '/settings/privacy'],
	['privacy-history', '/settings/privacy', (p) => sw(p, 'Recently viewed')],
	['privacy-end', '/settings/privacy', (p) => p.evaluate(() => scrollTo(0, 99_999))],
	['privacy-erase', '/settings/privacy', (p) => press(p, 'Erase everything')],
	['instance', '/settings/instance'],
	['instance-down', '/settings/instance', async (p) => {
		await p.evaluate(() => void (window.__pinfold.router.testCode = 'ROUTE_DOWN'));
		await press(p, 'Another instance');
		await p.getByRole('textbox').fill('pics.example.org');
		await press(p, 'Use this instance');
	}],
	['instance-ask', '/settings/instance', (p) => press(p, 'I2P instance')],
	['instance-type', '/settings/instance', (p) => press(p, 'Another instance')],
	['following', '/settings/following'],
	['hidden', '/settings/hidden'],
	['hidden-empty', '/settings/hidden', undefined, seed()],
	['about', '/settings/about'],
	['licenses', '/settings/about/licenses'],
	['donate', '/settings/donate']
];

const FINE = [
	// Names from the library and from Pinterest that are all of a label, the name of a currency, and units from Intl.
	/^aria-label: (?:Kitchen|Shared collage|Ideas for the long wall in the hallway upstairs)$/, /^alt: Example/, /^text: Monero$/, /^text: \d+ [MG]B$/,
	// Messages that were there before the language changed.
	/^text: (?:Undo|Stop|\d+ more (?:pictures|boards) loaded|This isn't a Pinfold file, or it is damaged\.|paste\.rs can't be reached right now\.)$/
];

/** What is wrong on the screen. The test languages leave plain Latin letters only where the catalog was not asked. */
function look(): string[] {
	const found: string[] = [];
	const cs = (e: Element) => getComputedStyle(e);
	const outside = 'bdi, [dir="auto"], [lang]:not(html), [dir="ltr"]:not(html), script, style, svg, [data-sveltekit-announcer], #svelte-announcer';
	const left = (text: string) => {
		let s = text.replace(/\u202e[^\u202c]*\u202c/g, ' ');
		for (let before = ''; before !== s; ) [before, s] = [s, s.replace(/\u2068[^\u2068\u2069]*\u2069/g, ' ')];
		return s.match(/(?<!\p{L})[A-Za-z][A-Za-z'’]+(?!\p{L})/u) ? s.trim().replace(/\s+/g, ' ') : null;
	};
	const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
	while (walker.nextNode()) {
		const parent = walker.currentNode.parentElement!;
		const words = left(walker.currentNode.nodeValue ?? '');
		if (words && !parent.closest(outside)) found.push(`text: ${words}`);
	}
	for (const e of document.querySelectorAll('body *')) {
		for (const name of ['aria-label', 'aria-description', 'aria-valuetext', 'aria-roledescription', 'title', 'placeholder', 'alt']) {
			const words = left(e.getAttribute(name) ?? '');
			if (words && !(name === 'alt' && e.closest('[dir="auto"]'))) found.push(`${name}: ${words}`);
		}
		const box = e.getBoundingClientRect();
		if (box.width < 2 || box.height < 2 || e.closest('svg') || cs(e).visibility === 'hidden') continue;
		let scrolls = false;
		for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) if (/auto|scroll|hidden|clip/.test(cs(a).overflowX)) scrolls = true;
		const name = `${e.tagName.toLowerCase()}.${e.className}: ${e.textContent?.trim().slice(0, 40)}`;
		if (!scrolls && (box.left < -1 || box.right > innerWidth + 1)) found.push(`outside the screen: ${name}`);
		if (e.matches('button, a, h1, h2, label') && !/auto|scroll/.test(cs(e).overflowX) && cs(e).textOverflow !== 'ellipsis' && cs(e).display !== 'inline' && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 1)
			found.push(`too wide for its place: ${name}`);
	}
	// A phone zooms out when something is wider than the screen, and innerWidth grows with it.
	if (Math.max(innerWidth, document.documentElement.scrollWidth) > 360) found.push('the page scrolls sideways');
	return [...new Set(found)];
}

async function judge(page: Page, language: (typeof LANGUAGES)[number], name: string): Promise<string[]> {
	await page.evaluate((l) => window.__pinfold.device.setLanguage(l), language);
	await expect.poll(() => page.evaluate(() => document.documentElement.lang)).toBe(language);
	await page.waitForTimeout(350);
	expect(await page.evaluate(() => document.documentElement.dir)).toBe(language === 'ar-XB' ? 'rtl' : 'ltr');
	if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${language}.png` });
	return (await page.evaluate(look)).filter((p) => !FINE.some((f) => f.test(p))).map((problem) => `${name}: ${problem}`);
}

test.each(LANGUAGES)('%s: every screen takes its words from the catalog and holds them', async (language) => {
	const found: string[] = [];
	for (const [name, path, then, start = full] of PLACES) {
		const { page, problems, close } = await app.open('/settings', { seed: start });
		await drawnPictures(page);
		if (path.includes('tulips')) await drawnAnswers(page);
		if (name === 'results-down') await down(page);
		await page.locator('h1').first().waitFor();
		await page.evaluate((path) => {
			const a = Object.assign(document.createElement('a'), { href: path });
			document.body.append(a);
			a.click();
			a.remove();
		}, path);
		await page.waitForTimeout(500);
		await then?.(page);
		await page.waitForTimeout(300);
		found.push(...(await judge(page, language, name)), ...problems.filter((p) => !p.includes('Not found: /no/such')).map((p) => `${name}: ${p}`));
		await close();
	}
	expect(found).toEqual([]);
}, 240_000);

test.each(LANGUAGES)('%s: the library and import', async (language) => {
	const found: string[] = [];
	for (const s of SCREENS) {
		const { page, problems, close } = await s.open(app, 'light', 1);
		found.push(...(await judge(page, language, `library-${s.name}`)), ...problems.map((p) => `${s.name}: ${p}`));
		await close();
	}
	expect(found).toEqual([]);
}, 240_000);

/** The languages that need the most room. PINFOLD_LANGUAGES=all or a list looks at others too. */
const chosen = process.env.PINFOLD_LANGUAGES ?? 'de fa my ru';
const REAL = chosen === 'all'
	? readdirSync(join(import.meta.dirname, '../../src/languages')).map((f) => f.replace('.json', '')).filter((l) => l !== 'en')
	: chosen.split(' ');

test('the translations fit on every screen', async () => {
	const found: string[] = [];
	for (const [name, path, then, start = full] of PLACES) {
		const { page, problems, close } = await app.open(path, { seed: start });
		await page.locator('h1').first().waitFor();
		await page.waitForTimeout(300);
		await then?.(page);
		await page.waitForTimeout(300);
		for (const language of REAL) {
			await page.evaluate((l) => window.__pinfold.device.setLanguage(l), language);
			await expect.poll(() => page.evaluate(() => document.documentElement.lang)).toBe(language);
			await page.waitForTimeout(250);
			if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${language}.png` });
			const wrong = (await page.evaluate(look)).filter((p) => /^(?:outside the screen|too wide|the page)/.test(p));
			found.push(...wrong.map((p) => `${language}: ${name}: ${p}`));
		}
		found.push(...problems.filter((p) => !p.includes('Not found: /no/such')).map((p) => `${name}: ${p}`));
		await close();
	}
	expect(found).toEqual([]);
}, 900_000);

test('a long message is shown whole, with its buttons below', async () => {
	const kitchen = SCREENS.find((s) => s.name === 'collection')!;
	const { page, close } = await kitchen.open(app, 'light', 1);
	await page.evaluate(() => window.__pinfold.device.setLanguage('fr'));
	await press(page, 'Sélectionner');
	for (const n of [0, 2, 3]) await page.getByRole('checkbox').nth(n).click();
	await press(page, 'Retirer les images sélectionnées');
	const text = page.locator('.toast p bdi');
	await text.waitFor();
	expect(await text.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
	await close();
});

test('with large text a message is still shown whole', async () => {
	const kitchen = SCREENS.find((s) => s.name === 'collection')!;
	for (const language of ['fr', 'ja', 'my']) {
		const { page, close } = await kitchen.open(app, 'light', 2);
		await press(page, 'Select');
		await page.getByRole('checkbox').first().click();
		const download = await page.getByRole('button', { name: 'Download selected pictures' }).elementHandle();
		await page.evaluate((l) => {
			window.__pinfold.device.setLanguage(l);
			window.__pinfold.device.failWith = 'PERMISSION_DENIED';
		}, language);
		await expect.poll(() => page.evaluate(() => document.documentElement.lang)).toBe(language);
		await download!.click();
		const text = page.locator('.toast p bdi').first();
		await text.waitFor();
		expect(await text.evaluate((e) => e.scrollHeight - e.clientHeight), language).toBeLessThanOrEqual(1);
		await close();
	}
});

test('starts in the language of the phone, and in English when there is no other', async () => {
	for (const [locale, lang, dir] of [['ar-XB', 'ar-XB', 'rtl'], ['de-DE', 'de', 'ltr'], ['fa-IR', 'fa', 'rtl'], ['nl-NL', 'en', 'ltr']]) {
		const { page, problems, close } = await app.open('/settings', { locale });
		await page.locator('h1').first().waitFor();
		await expect.poll(() => page.evaluate(() => [document.documentElement.lang, document.documentElement.dir])).toEqual([lang, dir]);
		expect(problems).toEqual([]);
		await close();
	}
});
