import type { Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Follow } from '../../src/lib/data/model.ts';
import { drawnPin, seed, topic, visit } from '../feed/screens.ts';
import { nativeBack, startHarness, type Harness } from '../harness/browser.ts';
import { drawnPictures } from '../ui/art.ts';

let app: Harness;
beforeAll(async () => {
	app = await startHarness();
});
afterAll(() => app?.close());

const ON = { config: { mode: 'instance', base: 'https://pics.example.org', images: 'query' } } as const;
const person: Follow = { kind: 'person', key: 'person:birch', person: { username: 'birch', name: 'Birch', avatar: null }, addedAt: 1 };
const board: Follow = {
	kind: 'board', key: 'board:alder/spring-table', board: { id: '500', name: 'Spring table', username: 'alder', slug: 'spring-table' }, addedAt: 1
};
const OFF = 'Turn off the instance';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const question = (page: Page) => page.getByRole('alertdialog');
const tabs = (page: Page) => page.getByRole('tab').allInnerTexts();
const kinds = (page: Page) => page.evaluate(() => [...new Set(window.__pinfold.router.requests.map((r) => r.kind))]);
const asked = (page: Page) => page.evaluate(() => window.__pinfold.router.requests.length);
const arrives = (page: Page, value: string) => page.evaluate((value) => window.__pinfold.device.emitIncoming({ kind: 'link', value }), value);
const yes = async (page: Page) => {
	await button(page, OFF).click();
	await question(page).getByRole('button', { name: 'Turn off' }).click();
	await page.locator('.toast').getByText('Instance turned off').waitFor();
};
async function open(path: string, o: Parameters<typeof seed>[0] = {}) {
	const opened = await app.open(path, { seed: seed({ route: ON, ...o }) });
	await drawnPictures(opened.page);
	return opened;
}

test('a board opens where it was asked for, but only after a yes, and Back leads to the search, which has all kinds again after a tap', async () => {
	const { page, problems, close } = await open('/search/results?q=cups&type=boards');
	await page.locator('main li').first().waitFor();
	expect(await tabs(page)).toEqual([]);
	await arrives(page, 'https://www.pinterest.com/alder/spring-table/');
	await page.getByText("This doesn't work with an instance.").waitFor();
	const before = await asked(page);

	await button(page, OFF).click();
	await question(page).getByText('Pinterest will then see your searches and your internet address.').waitFor();
	await nativeBack(page);
	await question(page).waitFor({ state: 'detached' });
	await button(page, OFF).click();
	await button(page, 'Cancel').click();
	await question(page).waitFor({ state: 'detached' });
	expect(new URL(page.url()).pathname).toBe('/board/alder/spring-table');
	expect(await asked(page)).toBe(before);
	expect(await kinds(page)).toEqual(['instance-search']);

	await yes(page);
	await page.locator('[data-screen=board] [data-pin]').first().waitFor();
	expect(new URL(page.url()).pathname).toBe('/board/alder/spring-table');
	await nativeBack(page);
	await button(page, 'Search with Pinterest').click();
	await page.locator('[data-screen=results] li').first().waitFor();
	expect(await tabs(page)).toEqual(['Pictures', 'Videos', 'Boards', 'People']);
	expect(await page.getByRole('tab', { selected: true }).innerText()).toBe('Boards');
	expect(await page.getByText(/^Pictures from/).count()).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

test('a person, also when both of the lists were looked at before', async () => {
	const { page, problems, close } = await open('/person/birch');
	await button(page, OFF).waitFor();
	await page.getByRole('tab', { name: 'Pictures' }).click();
	await button(page, OFF).waitFor();
	await page.getByRole('tab', { name: 'Boards' }).click();
	expect(await asked(page)).toBe(0);
	await yes(page);
	await page.locator('[data-board]').first().waitFor();
	await page.getByRole('tab', { name: 'Pictures' }).click();
	await page.locator('[data-pin]').first().waitFor();
	expect(await button(page, OFF).count()).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

test('a video plays after the yes', async () => {
	const video = drawnPin(3);
	const { page, close } = await open(`/pin/${video.id}`, { saved: [video] });
	const played = () => page.evaluate(() => window.__pinfold.player.played);
	await button(page, 'Play video').click();
	await page.getByText("Videos don't work with an instance.").waitFor();
	expect(await played()).toEqual([]);
	await yes(page);
	await expect.poll(played).toEqual([video.video!.url]);
	await close();
});

test('a short link opens, and Back does not lead to it again', async () => {
	const { page, close } = await open('/settings');
	await page.locator('h1').first().waitFor();
	await arrives(page, 'https://pin.it/abc123');
	await page.getByText("Short links don't work with an instance.").waitFor();
	expect(await asked(page)).toBe(0);
	await yes(page);
	await page.waitForURL('**/pin/23292123068924021');
	await nativeBack(page);
	await page.waitForURL('**/settings');
	await close();
});

test('a short link that is typed in Following works after the yes', async () => {
	const { page, problems, close } = await open('/settings/following');
	const field = page.getByLabel('Topic, @name or Pinterest link');
	await field.fill('https://pin.it/abc123');
	await field.press('Enter');
	await page.getByText("Short links don't work with an instance.").waitFor();
	expect(await asked(page)).toBe(0);
	await yes(page);
	await page.getByRole('link', { name: 'Open picture' }).waitFor();
	expect(await button(page, OFF).count()).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

test('the question goes when a link from another app opens another screen', async () => {
	const { page, close } = await open('/person/birch');
	await button(page, OFF).click();
	await question(page).waitFor();
	await arrives(page, 'https://www.pinterest.com/alder/spring-table/');
	await page.locator('[data-screen=board]').waitFor();
	await question(page).waitFor({ state: 'detached' });
	expect(await asked(page)).toBe(0);
	await close();
});

/** Picks an instance and leaves its page while it is still being checked. */
async function turnOnLate(page: Page, path: string) {
	await visit(page, '/settings/instance');
	await page.evaluate(() => void (window.__pinfold.router.delayMs = 1500));
	await page.getByRole('button', { name: /^bn\.opnxng\.com/ }).click();
	await question(page).getByRole('button', { name: 'Use it' }).click();
	await question(page).waitFor({ state: 'detached' });
	await page.evaluate(() => void (window.__pinfold.router.delayMs = 0));
	await visit(page, path);
}

test('an instance that is turned on while a search for videos is open: pictures take their place', async () => {
	const { page, problems, close } = await open('/settings', { route: {} });
	await turnOnLate(page, '/search/results?q=cups&type=videos');
	await expect.poll(() => tabs(page)).toHaveLength(4);
	await page.locator('.toast').getByText('Now using bn.opnxng.com').waitFor();
	await expect.poll(() => tabs(page)).toEqual([]);
	await page.getByText('Pictures from bn.opnxng.com').waitFor();
	await expect.poll(() => kinds(page)).toContain('instance-search');
	await page.locator('main li').first().waitFor();
	expect(problems).toEqual([]);
	await close();
});

test('an instance that is turned on while Home is open: Home starts again, without what cannot come', async () => {
	const { page, problems, close } = await open('/settings', { route: {}, follows: [person, topic('ceramics'), board] });
	await turnOnLate(page, '/');
	await page.getByRole('tab', { name: 'Birch' }).click();
	await page.locator('.toast').getByText('Now using bn.opnxng.com').waitFor();
	await expect.poll(() => tabs(page)).toEqual(['All', 'Ceramics']);
	expect(await page.getByRole('tab', { selected: true }).innerText()).toBe('All');
	await page.locator('main [data-pin]').first().waitFor();
	expect(await page.getByText(/didn't load/).count()).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

test('who follows only people and boards gets the mix of the day from the instance, and is told why', async () => {
	const { page, problems, close } = await open('/', { follows: [person, board] });
	await page.getByText('People and boards are paused while an instance is on, so here is a mix for today.').waitFor();
	await page.locator('main [data-pin]').first().waitFor();
	expect(await tabs(page)).toEqual([]);
	expect(await kinds(page)).toEqual(['instance-search']);

	await visit(page, '/person/alder');
	await yes(page);
	await page.locator('[data-board]').first().waitFor();
	await visit(page, '/');
	await expect.poll(() => tabs(page)).toEqual(['All', 'Birch', 'Spring table']);
	expect(await page.getByText(/are paused while/).count()).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

test('following somebody promises no pictures while an instance is on', async () => {
	const { page, close } = await open('/settings/following');
	const field = page.getByLabel('Topic, @name or Pinterest link');
	await field.fill('@birch');
	await field.press('Enter');
	await page.locator('.toast').getByText(/^Following .*birch.*\. New pictures come once the instance is off\.$/).waitFor();
	await field.fill('ceramics');
	await field.press('Enter');
	await page.locator('.toast').getByText(/^New pictures from .*eramics.* will show up on Home$/).waitFor();
	expect(await asked(page)).toBe(0);
	await close();
});
