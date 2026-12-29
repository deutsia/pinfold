import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { nativeBack, startHarness, type Harness, type OpenOptions } from '../harness/browser.ts';
import { backupFile, collectionFile, SCREENS } from './screens.ts';
import { collectionKey, idOf, mockLibrary, range, seedOf, type SeedPlan } from './seed.ts';

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const KITCHEN = `/library/${collectionKey(0)}`;

let app: Harness;
beforeAll(async () => {
	app = await startHarness();
});
afterAll(() => app?.close());

const open = (path: string, plan: SeedPlan = mockLibrary, options: OpenOptions = {}) => app.open(path, { ...options, seed: seedOf(plan) });
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const message = (page: Page) => page.locator('.toast');
const stored = (page: Page, ns: 'pin' | 'collection' | 'history') => page.evaluate((ns) => Object.keys(window.__pinfold.store.dump()[ns]), ns);
const members = (page: Page, id: string) =>
	page.evaluate((id) => (JSON.parse(window.__pinfold.store.dump().collection[id]) as { value: { pinIds: string[] } }).value.pinIds, id);
const path = (page: Page) => new URL(page.url()).pathname;
/** The page of a fresh load has the seed; going on inside the app keeps what was changed. */
const go = (page: Page, name: string | RegExp) => page.getByRole('link', { name }).first().click();
/** Waits until no sheet covers the screen. */
const closed = (page: Page) => page.locator('[role=dialog], [role=alertdialog]').waitFor({ state: 'detached' });
const actionsOf = (page: Page, n: number) => button(page, /^Actions for/).nth(n).evaluate((b) => (b as HTMLElement).click());

test('a new collection appears in the library, taken names are refused, a full phone says so', async () => {
	const { page, problems, close } = await open('/library');
	await button(page, 'New collection').click();
	const field = page.getByLabel('Name of the collection');
	await field.fill('kitchen');
	await button(page, 'Create').click();
	await page.getByText('There is already a collection with this name.').waitFor();
	await field.fill('Garden');
	await page.evaluate(() => (window.__pinfold.store.failWrites = 'STORAGE_FULL'));
	await button(page, 'Create').click();
	await message(page).getByText("Not saved. The phone's storage is full.").waitFor();
	expect(await field.inputValue()).toBe('Garden');
	expect(await page.getByRole('link', { name: 'Garden' }).count()).toBe(0);
	await page.evaluate(() => (window.__pinfold.store.failWrites = null));
	await button(page, 'Create').click();
	await page.getByRole('heading', { name: 'Garden', exact: true }).waitFor();
	await page.getByText('Nothing in Garden yet.').waitFor();
	await page.goBack();
	await page.getByRole('link', { name: 'Garden' }).waitFor();
	expect(await page.locator('main li a').first().innerText()).toContain('Garden');
	expect(problems).toEqual([]);
	await close();
});

test('a library with hundreds of collections measures their names together, not one by one', async () => {
	const { page, close } = await open('/search', { pins: 30, collections: range(0, 200).map((i): [string, number[]] => [`Collection ${i}`, [i % 30]]) });
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Performance.enable');
	const layouts = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'LayoutCount')!.value;
	const before = await layouts();
	await button(page, 'Library').click();
	await page.getByRole('link', { name: 'Collection 199' }).waitFor();
	await page.waitForTimeout(500);
	expect((await layouts()) - before).toBeLessThan(150);
	await close();
});

test('a library that cannot be read is not shown as empty, and trying again reads it', async () => {
	const { page, close } = await open('/settings');
	await page.addInitScript(() => {
		// The reads of the page start right after the fakes are there.
		Object.defineProperty(window, '__pinfold', {
			configurable: true,
			set(v: Window['__pinfold']) {
				v.store.failReads = 'STORAGE_ERROR';
				Object.defineProperty(window, '__pinfold', { value: v, writable: true });
			}
		});
	});
	for (const where of ['/library', KITCHEN, '/library/recent', '/import']) {
		await page.goto(app.origin + where);
		await page.getByText("Pinfold can't open your library").waitFor();
		expect(await page.getByText(/appear here|no longer here/).count()).toBe(0);
	}
	await page.goto(`${app.origin}/library`);
	await page.getByText("Pinfold can't open your library").waitFor();
	await page.evaluate(() => (window.__pinfold.store.failReads = null));
	await button(page, 'Try again').click();
	await page.getByRole('link', { name: 'All saved' }).waitFor();
	await close();
});

test('removing from a collection by the menu keeps the pin, and undo puts it back in its place', async () => {
	const { page, problems, close } = await open(KITCHEN);
	const before = await members(page, collectionKey(0));
	await page.locator('main li').first().waitFor();
	await actionsOf(page, 1);
	await button(page, 'Remove from Kitchen').click();
	await message(page).getByText('Removed from Kitchen. Still in All saved.').waitFor();
	await page.getByText('30 pictures').waitFor();
	expect(await stored(page, 'pin')).toHaveLength(248);
	await button(page, 'Undo').click();
	await page.getByText('31 pictures').waitFor();
	expect(await members(page, collectionKey(0))).toEqual(before);
	expect(problems).toEqual([]);
	await close();
});

test('the keyboard keeps its place when a selection begins, ends or takes pictures away', async () => {
	const { page, problems, close } = await open('/library/all');
	const at = () => page.evaluate(() => {
		const e = document.activeElement!;
		return e.closest<HTMLElement>('[data-pin]')?.dataset.pin ?? e.textContent?.trim();
	});
	await page.locator('[data-pin]').nth(4).waitFor();
	const ids = await page.locator('[data-pin]').evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.pin));
	const select = page.getByRole('button', { name: 'Select', exact: true });
	await select.focus();
	await page.keyboard.press('Enter');
	await expect.poll(at).toBe('Select all');
	await nativeBack(page);
	await expect.poll(at).toBe('Select');

	await page.keyboard.press('Enter');
	await page.getByRole('checkbox').nth(2).focus();
	await page.keyboard.press('Enter');
	await nativeBack(page);
	await select.waitFor();
	await expect.poll(at).toBe(ids[2]);

	await button(page, /^Actions for/).nth(3).focus();
	await page.keyboard.press('Enter');
	await page.getByRole('dialog').getByRole('button', { name: 'Select' }).focus();
	await page.keyboard.press('Enter');
	await closed(page);
	await expect.poll(at).toBe(ids[3]);
	await button(page, 'Unsave selected pictures').focus();
	await page.keyboard.press('Enter');
	await message(page).waitFor();
	await expect.poll(at).toBe(ids[4]);
	expect(problems).toEqual([]);
	await close();
});

test('the question about a selection is shown whole, also with large text on a small phone', async () => {
	for (const name of ['select-unsave', 'select-add']) {
		const small = { ...app, open: (path: string, o?: OpenOptions) => app.open(path, { ...o, width: 320, height: 640 }) };
		const { page, close } = await SCREENS.find((s) => s.name === name)!.open(small, 'light', 2);
		for (const language of ['de', 'ru', 'ja']) {
			await page.evaluate((l) => window.__pinfold.device.setLanguage(l), language);
			await expect.poll(() => page.evaluate(() => document.documentElement.lang)).toBe(language);
			await page.waitForTimeout(250);
			const cut = await page.locator('[aria-modal] h2').evaluate((h) => h.scrollHeight - h.clientHeight);
			expect(cut, `${name} ${language}`).toBeLessThan(4);
			// The last button can be reached.
			const last = page.locator('[aria-modal] button').last();
			const end = await last.evaluate((b) => {
				b.scrollIntoView({ block: 'end' });
				return b.getBoundingClientRect().bottom;
			});
			expect(end).toBeLessThan(641);
		}
		await close();
	}
});

test('selecting: back ends it, all can be chosen, unsaving all asks first, and it can be undone', async () => {
	const { page, problems, close } = await open('/library/all', { ...mockLibrary, pins: 60, collections: [['Kitchen', range(0, 20)]] });
	await button(page, 'Select').click();
	await page.getByRole('heading', { name: 'Select pictures' }).waitFor();
	expect(await button(page, 'Unsave selected pictures').isDisabled()).toBe(true);
	await page.getByRole('checkbox').nth(1).click();
	await page.getByRole('heading', { name: '1 selected' }).waitFor();
	await button(page, 'Go back').click();
	await page.getByRole('heading', { name: 'All saved' }).waitFor();
	expect(path(page)).toBe('/library/all');

	await button(page, 'Select').click();
	await button(page, 'Select all').click();
	await page.getByRole('heading', { name: '60 selected' }).waitFor();
	await button(page, 'Unsave selected pictures').click();
	await button(page, 'Cancel').click();
	await closed(page);
	expect(await stored(page, 'pin')).toHaveLength(60);
	const before = await page.evaluate(() => window.__pinfold.store.dump());
	await page.getByRole('checkbox').nth(0).click();
	await button(page, 'Unsave selected pictures').click();
	await message(page).getByText('Unsaved 59 pictures, also from Kitchen').waitFor();
	expect(await stored(page, 'pin')).toEqual([idOf(0)]);
	expect(await members(page, collectionKey(0))).toEqual([idOf(0)]);
	await button(page, 'Undo').click();
	await message(page).getByText('Put back').waitFor();
	const after = await page.evaluate(() => window.__pinfold.store.dump());
	expect(after.pin).toEqual(before.pin);
	expect(await members(page, collectionKey(0))).toEqual(range(0, 20).map(idOf));

	// The message from before does not cover the question that comes after it.
	await button(page, 'Select').click();
	for (const n of [0, 1]) await page.getByRole('checkbox').nth(n).click();
	await button(page, 'Unsave selected pictures').click();
	await message(page).getByText('Unsaved 2 pictures').waitFor();
	await button(page, 'Select').click();
	await button(page, 'Select all').click();
	await button(page, 'Unsave selected pictures').click();
	await page.waitForTimeout(400);
	const cancel = (await button(page, 'Cancel').boundingBox())!;
	expect(cancel.y + cancel.height).toBeLessThanOrEqual((await page.locator('.toast').boundingBox())!.y);
	expect(problems).toEqual([]);
	await close();
});

test('downloads report failures truthfully and leave the failed pins selected', async () => {
	const { page, close } = await open(KITCHEN);
	await button(page, 'Select').click();
	for (const n of [0, 1, 2]) await page.getByRole('checkbox').nth(n).click();
	await page.evaluate(() => (window.__pinfold.device.failWith = 'BAD_CONTENT'));
	await button(page, 'Download selected pictures').click();
	await message(page).getByText('Nothing was downloaded.', { exact: true }).waitFor();
	await page.getByRole('heading', { name: '3 selected' }).waitFor();
	await page.evaluate(() => (window.__pinfold.device.failWith = null));
	await button(page, 'Download selected pictures').click();
	await message(page).getByText('Downloaded all 3.', { exact: true }).waitFor();
	await page.getByRole('heading', { name: 'Kitchen' }).waitFor();
	await close();
});

test('a download that is tried again shows how far it is, and leaves other ticks alone', async () => {
	const { page, close } = await open(KITCHEN);
	const device = (failWith: 'BAD_CONTENT' | null, slowMs = 0) =>
		page.evaluate((d) => void Object.assign(window.__pinfold.device, d), { failWith, slowMs });
	const fail = async () => {
		await device('BAD_CONTENT');
		await button(page, 'Download selected pictures').click();
		await button(page, 'Try again').waitFor();
	};
	await button(page, 'Select').click();
	await expect.poll(() => page.evaluate(() => document.activeElement?.textContent?.trim())).toBe('Select all');
	await page.getByRole('checkbox').nth(0).click();
	await page.getByRole('status').getByText('1 of 31').waitFor();
	await fail();
	await page.getByRole('checkbox').nth(0).click();
	for (const n of [1, 2]) await page.getByRole('checkbox').nth(n).click();
	await device(null);
	await button(page, 'Try again').click();
	await message(page).getByText('Downloaded', { exact: true }).waitFor();
	await page.getByRole('heading', { name: '2 selected' }).waitFor();

	await fail();
	await button(page, 'Go back').click();
	await page.getByRole('heading', { name: 'Kitchen' }).waitFor();
	await device(null, 1500);
	await button(page, 'Try again').click();
	await page.getByText('Downloading 1 of 2').waitFor();
	await button(page, 'Stop').click();
	await message(page).getByText('Stopped', { exact: false }).waitFor();
	await close();
});

test('a download that is tried again after its collection was left can be seen and stopped, and runs only once', async () => {
	const { page, problems, close } = await open('/library');
	const device = (failWith: 'BAD_CONTENT' | null, slowMs = 0) =>
		page.evaluate((d) => {
			Object.assign(window.__pinfold.device, d);
			window.__pinfold.device.calls.length = 0;
		}, { failWith, slowMs });
	const calls = () => page.evaluate(() => window.__pinfold.device.calls.filter((c) => c.method === 'saveMedia').length);
	const failAndLeave = async () => {
		await go(page, 'Kitchen');
		await button(page, 'Select').click();
		await button(page, 'Select all').click();
		await device('BAD_CONTENT');
		await button(page, 'Download selected pictures').click();
		await message(page).getByText('Nothing was downloaded').waitFor();
		await nativeBack(page);
		await nativeBack(page);
		await expect.poll(() => path(page)).toBe('/library');
		await device(null, 300);
		await button(page, 'Try again').click();
	};
	await failAndLeave();
	await message(page).getByText(/^Downloading [1-3] of 31$/).waitFor();
	await message(page).getByText(/^Downloading [4-9] of 31$/).waitFor();
	// Any collection shows it in its own way, and it goes on when that one is left.
	await go(page, 'Kitchen');
	await page.locator('.job').getByText(/^Downloading \d+ of 31$/).waitFor();
	await message(page).waitFor({ state: 'detached' });
	expect(await button(page, 'Stop').count()).toBe(1);
	expect(await button(page, 'Download selected pictures').count()).toBe(0);
	await nativeBack(page);
	await expect.poll(() => path(page)).toBe('/library');
	await message(page).getByText(/^Downloading \d+ of 31$/).waitFor();
	await button(page, 'Stop').click();
	await message(page).getByText(/^Downloaded \d+ of 31. Stopped/).waitFor();
	const stoppedAt = await calls();
	expect(stoppedAt).toBeLessThan(31);
	await page.waitForTimeout(700);
	expect(await calls()).toBe(stoppedAt);

	await failAndLeave();
	await device(null, 20);
	await message(page).getByText('Downloaded all 31').waitFor();

	// One that was started on the screen ends with it.
	await go(page, 'Kitchen');
	await button(page, 'Select').click();
	await button(page, 'Select all').click();
	await device(null, 300);
	await button(page, 'Download selected pictures').click();
	await expect.poll(calls).toBeGreaterThan(0);
	await page.evaluate(() => history.back());
	await message(page).getByText(/^Downloaded \d of 31. Stopped/).waitFor();
	expect(problems).toEqual([]);
	await close();
});

test('a download that is tried again after its collection was left ends when the instance is turned off', async () => {
	const { page, close } = await app.open(KITCHEN, {
		seed: { ...seedOf(mockLibrary), route: { config: { mode: 'instance', base: 'https://pics.example.org', images: 'query' } } }
	});
	const calls = () => page.evaluate(() => window.__pinfold.device.calls.filter((c) => c.method === 'saveMedia').length);
	await button(page, 'Select').click();
	await button(page, 'Select all').click();
	await page.evaluate(() => (window.__pinfold.device.failWith = 'BAD_CONTENT'));
	await button(page, 'Download selected pictures').click();
	await button(page, 'Try again').waitFor();
	await page.evaluate(() => {
		Object.assign(window.__pinfold.device, { failWith: null, slowMs: 400 });
		const a = Object.assign(document.createElement('a'), { href: '/settings/instance' });
		document.body.append(a);
		a.click();
		a.remove();
	});
	await page.getByRole('switch').waitFor();
	await button(page, 'Try again').click();
	await message(page).getByText(/^Downloading [2-9] of 31$/).waitFor();
	await page.getByRole('switch').click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Turn off' }).click();
	await message(page).getByText(/^Downloaded \d+ of 31. Stopped/).waitFor();
	const stoppedAt = await calls();
	await page.waitForTimeout(1200);
	expect(await calls()).toBe(stoppedAt);
	await close();
});

test('selected pictures go to another collection or a new one', async () => {
	const { page, close } = await open(KITCHEN);
	await button(page, 'Select').click();
	for (const n of [0, 1]) await page.getByRole('checkbox').nth(n).click();
	await button(page, 'Also add to another collection').click();
	await page.getByRole('dialog').getByRole('button', { name: 'Balcony' }).click();
	await closed(page);
	await message(page).getByText('Added 2 pictures to Balcony').waitFor();
	expect((await members(page, collectionKey(2))).slice(0, 3)).toEqual([1, 2, 4].map(idOf));

	await button(page, 'Select').click();
	await page.getByRole('checkbox').nth(0).click();
	await button(page, 'Move to another collection').click();
	await page.getByRole('dialog').getByRole('button', { name: 'New collection' }).click();
	await page.getByLabel('Name of the collection').fill('Garden');
	await button(page, 'Create and move').click();
	await message(page).getByText('Moved 1 picture to Garden').waitFor();
	await page.getByText('30 pictures').waitFor();
	await button(page, 'Undo').click();
	await page.getByText('31 pictures').waitFor();
	expect(await stored(page, 'collection')).toHaveLength(5);
	await close();
});

test('an empty collection is filled by ticking pictures, and leaving with ticks asks first', async () => {
	const { page, problems, close } = await open('/library');
	const id = collectionKey(4);
	await go(page, 'Nothing yet');
	await button(page, 'Add pictures').click();
	await page.getByRole('heading', { name: 'Add to Nothing yet' }).waitFor();
	expect(await button(page, 'Select pictures').isDisabled()).toBe(true);
	await page.getByRole('checkbox').nth(0).click();
	// Ticks stay when the other tab is opened.
	await page.getByRole('tab', { name: 'Not in a collection' }).click();
	await page.locator(`[data-pin="${idOf(8)}"]`).waitFor();
	expect(await page.locator(`[data-pin="${idOf(0)}"]`).count()).toBe(0);
	await page.locator(`[data-pin="${idOf(8)}"] [role=checkbox]`).click();
	await button(page, 'Close').click();
	await page.getByRole('dialog', { name: 'Leave without adding 2 pictures?' }).getByRole('button', { name: 'Close' }).click();
	await closed(page);
	await button(page, 'Add 2 pictures').click();
	await message(page).getByText('Added 2 pictures to Nothing yet').waitFor();
	expect(path(page)).toBe(`/library/${id}`);
	expect(await members(page, id)).toEqual([0, 8].map(idOf));
	await button(page, 'Undo').click();
	await page.getByText('Nothing in Nothing yet yet.').waitFor();

	await button(page, 'Add pictures').click();
	await page.getByRole('checkbox').nth(0).click();
	// The back button of the phone closes the question, and the next time it asks again.
	const question = page.getByRole('dialog', { name: 'Leave without adding 1 picture?' });
	for (let i = 0; i < 2; i++) {
		await nativeBack(page);
		await question.waitFor();
		await nativeBack(page);
		await closed(page);
		await button(page, 'Add 1 picture').waitFor();
	}
	await button(page, 'Close').click();
	await button(page, 'Leave').click();
	await page.getByRole('heading', { name: 'Nothing yet', exact: true }).waitFor();
	expect(await members(page, id)).toEqual([]);
	expect(problems).toEqual([]);
	await close();
});

test('pictures in no collection have a tab, which stays for the way back', async () => {
	const { page, close } = await open('/library', { pins: 12, collections: [['Kitchen', range(0, 9)]] });
	await go(page, 'All saved');
	await page.getByRole('tab', { name: 'Not in a collection' }).click();
	await page.getByText('3 pictures').waitFor();
	await page.locator('main li a').first().click();
	await expect.poll(() => path(page)).toMatch(/^\/pin\//);
	await page.goBack();
	await page.getByText('3 pictures').waitFor();
	await button(page, 'Select').click();
	await button(page, 'Select all').click();
	await button(page, 'Add to a collection').click();
	await page.getByRole('dialog').getByRole('button', { name: 'Kitchen' }).click();
	await message(page).getByText('Added 3 pictures to Kitchen').waitFor();
	await page.getByText('Every saved picture is in a collection.').waitFor();
	await close();
});

test('what is ticked under All is not unsaved from the other tab', async () => {
	const { page, close } = await open('/library/all', { pins: 12, collections: [['Kitchen', range(0, 9)]] });
	const tab = (name: string) => page.getByRole('tab', { name }).click();
	await button(page, 'Select').click();
	for (const n of [0, 1]) await page.locator(`[data-pin="${idOf(n)}"] [role=checkbox]`).click();
	await page.getByRole('heading', { name: '2 selected' }).waitFor();
	await tab('Not in a collection');
	await page.getByRole('heading', { name: 'Select pictures' }).waitFor();
	await tab('All');
	await page.getByRole('heading', { name: '2 selected' }).waitFor();
	await tab('Not in a collection');
	await button(page, 'Select all').click();
	await button(page, 'Unsave selected pictures').click();
	await message(page).getByText('Unsaved 3 pictures').waitFor();
	expect(await stored(page, 'pin')).toHaveLength(9);
	await close();
});

test('rename, share, and delete with undo', async () => {
	const { page, problems, close } = await open('/library');
	await go(page, 'Kitchen');
	await button(page, 'More for this collection').click();
	await button(page, 'Rename').click();
	const field = page.getByLabel('Name of the collection');
	expect(await field.inputValue()).toBe('Kitchen');
	await field.fill('Cooking');
	await button(page, 'Save name').click();
	await page.getByRole('heading', { name: 'Cooking' }).waitFor();
	await closed(page);

	await button(page, 'More for this collection').click();
	await button(page, /^Share/).click();
	await page.getByRole('dialog', { name: 'Share Cooking' }).getByRole('button', { name: /^Send a link/ }).click();
	const shared = () => page.evaluate(() => window.__pinfold.device.calls.filter((c) => c.method === 'shareText').map((c) => (c.args as { text: string }).text));
	await expect.poll(async () => (await shared()).length).toBe(1);
	expect((await shared())[0]).toMatch(/^https:\/\/pinfold\.deutsia\.com\/#[\w-]{22}$/);
	await closed(page);

	await button(page, 'More for this collection').click();
	await button(page, /^Share/).click();
	await button(page, /^Send a file/).click();
	await expect.poll(() => page.evaluate(() => window.__pinfold.device.calls.filter((c) => c.method === 'shareFile').length)).toBe(1);
	await closed(page);

	const before = await members(page, collectionKey(0));
	await button(page, 'More for this collection').click();
	await button(page, /^Delete collection/).click();
	await message(page).getByText('Cooking is deleted. Its pictures are still in All saved.').waitFor();
	await expect.poll(() => path(page)).toBe('/library');
	expect(await page.getByRole('link', { name: 'Cooking' }).count()).toBe(0);
	await button(page, 'Undo').click();
	await page.getByRole('link', { name: 'Cooking' }).waitFor();
	expect(await members(page, collectionKey(0))).toEqual(before);
	expect(await page.evaluate(() => window.__pinfold.router.requests.map((r) => r.kind))).toEqual(['share']);
	expect(problems).toEqual([]);
	await close();
});

test('going back finds the same place, a new visit starts at the top', async () => {
	const { page, close } = await open('/library');
	const settled = () => page.waitForTimeout(250);
	await go(page, 'All saved');
	await page.locator('[data-screen=collection] li').first().waitFor();
	await page.evaluate(() => scrollTo(0, 4000));
	await settled();
	const tile = page.locator('main li a').nth(12);
	const id = await tile.evaluate((a) => a.closest<HTMLElement>('[data-pin]')!.dataset.pin);
	await tile.evaluate((a) => (a as HTMLElement).click());
	await expect.poll(() => path(page)).toBe(`/pin/${id}`);
	await page.goBack();
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(4000);
	await expect.poll(() => page.evaluate(() => document.activeElement?.closest<HTMLElement>('[data-pin]')?.dataset.pin)).toBe(id);
	await page.goBack();
	await go(page, 'All saved');
	await page.locator('[data-screen=collection] li').first().waitFor();
	await settled();
	expect(await page.evaluate(() => scrollY)).toBe(0);
	await close();
});

test('the order can be turned round, also for the way back', async () => {
	const { page, close } = await open('/library');
	const first = () => page.locator('main li[aria-posinset="1"] [data-pin]').getAttribute('data-pin');
	await go(page, 'Kitchen');
	expect(await first()).toBe(idOf(1));
	await button(page, 'More for this collection').click();
	await button(page, 'Sort: newest first').click();
	await expect.poll(first).toBe(idOf(47));
	await page.goBack();
	await go(page, 'Kitchen');
	expect(await first()).toBe(idOf(47));
	await close();
});

/** Thousands of pictures over a year and a bit, two of them without a date. */
test('a copy that was replaced when the picture was opened shows the new one, also on the way back', async () => {
	const { page, problems, close } = await open('/library', { pins: 3 });
	const sources = (where: string, n: number) =>
		page.locator(`${where} img.shown`).evaluateAll((all, n) => all.map((i) => i.getAttribute('src')!).filter((s) => s.includes(`sample${n}.jpg`)).map((s) => s.split('/').at(-1)), n);
	const renewed = () => page.evaluate(() => window.__pinfold.router.renewed);
	await go(page, 'All saved');
	const tile = (n: number) => page.locator(`main [data-pin="${idOf(n)}"]`).first();
	await expect.poll(() => sources('main', 1)).toEqual(['sample1.jpg']);
	expect(await renewed()).toEqual([]);

	// Nothing was wrong with this one.
	await tile(0).click();
	await expect.poll(async () => (await renewed()).length).toBe(1);
	await expect.poll(async () => new Set(await sources('.stage', 0))).toEqual(new Set(['sample0.jpg']));
	await nativeBack(page);

	await page.evaluate(() => (window.__pinfold.router.renews = true));
	await tile(1).click();
	await expect.poll(async () => new Set(await sources('.stage', 1))).toEqual(new Set(['sample1.jpg?1']));
	expect(await renewed()).toEqual([0, 1].map((n) => expect.stringContaining(`sample${n}.jpg`)));
	await nativeBack(page);
	await expect.poll(() => sources('main', 1)).toEqual(['sample1.jpg?1']);
	expect(await sources('main', 0)).toEqual(['sample0.jpg']);
	expect(problems).toEqual([]);
	await close();
});

const DAY = 86_400_000;
const years: SeedPlan = { pins: 4000, collections: [['Kitchen', range(0, 5)]], saved: (n) => (n < 3998 ? Date.UTC(2026, 10, 28, 12) - Math.floor(n / 16) * DAY - n : -n) };

test('all saved has months, in both orders, for thousands of pictures, and going back finds the place', async () => {
	const { page, problems, close } = await open('/library', years);
	await go(page, 'All saved');
	const names = () => page.locator('main section h2').allInnerTexts();
	const first = () => page.locator('main section li [data-pin]').first().getAttribute('data-pin');
	await page.getByRole('heading', { name: 'November 2026' }).waitFor();
	const newest = await names();
	expect(newest.slice(0, 2)).toEqual(['November 2026', 'October 2026']);
	expect(newest.at(-1)).toBe('Date not known');
	expect(newest).toHaveLength(10);
	expect(await page.locator('main li').count()).toBeLessThanOrEqual(41);

	await page.getByRole('heading', { name: 'September 2026' }).evaluate((h) => scrollTo(0, h.parentElement!.getBoundingClientRect().top + scrollY + 900));
	await page.waitForTimeout(250);
	// The month stays in sight, right below the title.
	const [bar, month] = await Promise.all([page.locator('header').boundingBox(), page.getByRole('heading', { name: 'September 2026' }).boundingBox()]);
	expect(Math.abs(month!.y - bar!.y - bar!.height)).toBeLessThanOrEqual(1);
	const y = await page.evaluate(() => scrollY);
	const tile = page.locator('main li a').nth(12);
	const id = await tile.evaluate((a) => a.closest<HTMLElement>('[data-pin]')!.dataset.pin);
	await tile.evaluate((a) => (a as HTMLElement).click());
	await expect.poll(() => path(page)).toBe(`/pin/${id}`);
	await page.goBack();
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(y);
	await expect.poll(() => page.evaluate(() => document.activeElement?.closest<HTMLElement>('[data-pin]')?.dataset.pin)).toBe(id);

	await button(page, 'Sort: newest first').evaluate((b) => (b as HTMLElement).click());
	await expect.poll(names).toEqual(newest.toReversed());
	await expect.poll(first).toBe(idOf(3999));
	expect(await page.evaluate(() => scrollY)).toBe(0);
	await page.getByRole('tab', { name: 'Not in a collection' }).click();
	await page.getByText('3,995 pictures').waitFor();
	expect(await names()).toEqual(newest.toReversed());
	expect(problems).toEqual([]);
	await close();
});

test('thousands of pictures are added to a collection and unsaved without a long wait', async () => {
	const pins = 12_000;
	const parts = range(0, 100).map((i): [string, number[]] => [`Part ${i}`, range(i * 120, (i + 1) * 120)]);
	const { page, close } = await open('/library/all', { pins, collections: [['Target', []], ...parts] });
	await page.evaluate(() => {
		const w = window as unknown as { longest: number };
		w.longest = 0;
		new PerformanceObserver((l) => l.getEntries().forEach((e) => (w.longest = Math.max(w.longest, e.duration)))).observe({ type: 'longtask' });
	});
	/** The longest time in which the page did not react, since the last call. */
	const longest = async () => {
		await page.waitForTimeout(300);
		return page.evaluate(() => {
			const w = window as unknown as { longest: number };
			const ms = w.longest;
			w.longest = 0;
			return ms;
		});
	};
	const choose = async () => {
		await button(page, 'Select').click();
		await button(page, 'Select all').click();
		await page.getByRole('heading', { name: '12,000 selected' }).waitFor();
	};
	await choose();
	await button(page, 'Add to a collection').click();
	const target = page.getByRole('dialog').getByRole('button', { name: 'Target' });
	await target.waitFor();
	await longest();
	await target.click();
	await message(page).getByText('Added 12,000 pictures to Target').waitFor();
	const add = await longest();
	await choose();
	// One stays, so that nothing is asked.
	await page.locator(`[data-pin="${idOf(0)}"] [role=checkbox]`).click();
	await longest();
	await button(page, 'Unsave selected pictures').click();
	await message(page).getByText('Unsaved 11,999 pictures').waitFor();
	const unsave = await longest();
	expect(add).toBeLessThan(1200);
	expect(unsave).toBeLessThan(1200);
	await close();
});

test('unsaving a whole month takes its heading along, moves nothing on the screen, and Undo brings both back', async () => {
	// Three pictures in November, then twelve in every month before it.
	const { page, close } = await open('/library/all', { pins: 63, saved: (n) => Date.UTC(2026, n < 3 ? 10 : 9 - Math.floor((n - 3) / 12), 15, 12) - n });
	const names = () => page.locator('main section h2').allInnerTexts();
	await page.getByRole('heading', { name: 'November 2026' }).waitFor();
	const before = await names();
	expect(before).toHaveLength(6);
	await button(page, 'Select').click();
	for (const n of [0, 1, 2]) await page.locator(`[data-pin="${idOf(n)}"] [role=checkbox]`).click();
	const seen = page.locator(`[data-pin="${idOf(20)}"]`);
	await page.evaluate(() => scrollTo(0, 1500));
	await seen.waitFor();
	await page.waitForTimeout(250);
	const place = async () => (await seen.boundingBox())!.y;
	const y = await place();
	await button(page, 'Unsave selected pictures').click();
	await expect.poll(names).toEqual(before.slice(1));
	expect(Math.abs((await place()) - y)).toBeLessThanOrEqual(1);
	await button(page, 'Undo').click();
	await expect.poll(names).toEqual(before);
	expect(Math.abs((await place()) - y)).toBeLessThanOrEqual(1);
	expect(await stored(page, 'pin')).toHaveLength(63);

	await button(page, 'Select').click();
	await button(page, 'Select all').click();
	await page.getByRole('heading', { name: '63 selected' }).waitFor();
	await close();
});

test('a month never hides what the keyboard is on, and keeps its room when the language changes', async () => {
	const { page, close } = await open('/library/all', years, { textScale: 2 });
	await page.locator('main li').first().waitFor();
	await page.evaluate(() => scrollTo(0, 2500));
	await page.waitForTimeout(250);
	await page.locator('main li a').evaluateAll((all) => (all.find((a) => a.getBoundingClientRect().top > 150) as HTMLElement).focus({ preventScroll: true }));
	for (let i = 0; i < 16; i++) {
		await page.keyboard.press('Shift+Tab');
		await page.waitForTimeout(60);
		const [top, covered] = await page.evaluate(() => {
			const under = [...document.querySelectorAll('main section h2')].map((h) => h.getBoundingClientRect()).filter((r) => r.top < 200 && r.bottom > 0);
			return [document.activeElement!.getBoundingClientRect().top, Math.max(...under.map((r) => r.bottom))];
		});
		expect(top).toBeGreaterThanOrEqual(covered - 1);
	}
	await page.evaluate(() => scrollTo(0, 0));
	await page.evaluate(() => window.__pinfold.device.setLanguage('my'));
	const room = () =>
		page.locator('main section').first().evaluate((s) => {
			const top = (e: Element) => e.getBoundingClientRect().top;
			return top(s.querySelector('li')!) - s.querySelector('h2')!.getBoundingClientRect().bottom;
		});
	await page.locator('main section h2').getByText('နိုဝင်ဘာ').waitFor();
	await expect.poll(room).toBeGreaterThanOrEqual(-1);
	await close();
});

test('a collection has no months', async () => {
	const { page, close } = await open(KITCHEN, { ...years, collections: [['Kitchen', range(0, 100)]] });
	await page.locator('main li').first().waitFor();
	expect(await page.locator('main h2').count()).toBe(0);
	await close();
});

test('search looks on the phone only and survives going to a pin and back', async () => {
	const { page, problems, close } = await open('/library');
	await go(page, 'Search the library');
	const requests = () => page.evaluate(() => window.__pinfold.router.requests.map((r) => r.url));
	const field = page.getByRole('searchbox', { name: 'Search the library' });
	await expect.poll(() => field.evaluate((f) => f === document.activeElement)).toBe(true);
	await field.fill('kitch');
	await page.getByRole('link', { name: 'Kitchen' }).waitFor();
	await field.fill('yellow tulips');
	await page.getByRole('heading', { name: '31 pictures' }).waitFor();
	expect(await requests()).toEqual([]);
	await page.locator('main li a').first().click();
	await expect.poll(() => path(page)).toMatch(/^\/pin\//);
	await page.goBack();
	await page.getByRole('heading', { name: '31 pictures' }).waitFor();
	expect(await field.inputValue()).toBe('yellow tulips');
	await field.fill('submarine');
	await page.getByText('Nothing saved for “submarine”.').waitFor();
	// Only what the pin screen asked for.
	expect((await requests()).filter((url) => !/\/(?:Pin|RelatedPinFeed)Resource\//.test(url))).toEqual([]);
	expect(problems).toEqual([]);
	await close();
});

test('recently viewed: off records nothing until it is turned on; clearing can be undone; day names stay in sight', async () => {
	const off = await open('/library/recent');
	await off.page.getByRole('heading', { name: 'Recently viewed is off' }).waitFor();
	await button(off.page, 'Turn on').click();
	await off.page.getByText('Pictures you open from now on appear here. Kept for 30 days, on this phone.').waitFor();
	expect(await off.page.evaluate(() => window.__pinfold.store.dump().setting.history)).toBe('"keep"');
	await off.close();

	const now = Date.now();
	const viewed = range(0, 200).map((n): [number, number] => [n, now - n * 3 * 3_600_000]);
	const { page, problems, close } = await open('/library/recent', { ...mockLibrary, settings: { history: 'keep', historyDays: 0 }, viewed });
	await page.getByRole('heading', { name: 'Yesterday' }).waitFor({ state: 'attached' });
	await page.evaluate(() => scrollTo(0, 3000));
	await page.waitForTimeout(200);
	expect(await page.evaluate(() => {
		const bar = document.querySelector('.head')!.getBoundingClientRect().bottom;
		return !!document.elementFromPoint(40, bar + 12)?.closest('section h2');
	})).toBe(true);
	expect(await page.locator('main li').count()).toBeLessThanOrEqual(40);
	const tile = page.locator('main li a').nth(10);
	const id = await tile.evaluate((a) => a.closest<HTMLElement>('[data-pin]')!.dataset.pin);
	await tile.evaluate((a) => (a as HTMLElement).click());
	await expect.poll(() => path(page)).toMatch(/^\/pin\//);
	await page.goBack();
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(3000);
	await expect.poll(() => page.evaluate(() => document.activeElement?.closest<HTMLElement>('[data-pin]')?.dataset.pin)).toBe(id);

	await actionsOf(page, 0);
	await button(page, 'Remove from Recently viewed').click();
	await message(page).getByText('Removed from Recently viewed').waitFor();
	expect(await stored(page, 'history')).toHaveLength(199);
	await page.getByRole('button', { name: 'Clear', exact: true }).click();
	await page.getByRole('heading', { name: "It's on" }).waitFor();
	expect(await stored(page, 'history')).toEqual([]);
	await button(page, 'Undo').click();
	await page.getByRole('heading', { name: 'Yesterday' }).waitFor({ state: 'attached' });
	expect(await stored(page, 'history')).toHaveLength(199);
	// Two changes in a row: one Undo takes both back.
	await button(page, 'Change how long they are kept').click();
	await page.getByRole('dialog').getByRole('button', { name: '7 days', exact: true }).click();
	await expect.poll(async () => (await stored(page, 'history')).length).toBeLessThan(60);
	await closed(page);
	await page.getByRole('button', { name: 'Clear', exact: true }).click();
	await page.getByRole('heading', { name: "It's on" }).waitFor();
	await button(page, 'Undo').click();
	await expect.poll(async () => (await stored(page, 'history')).length).toBe(199);
	expect(await page.evaluate(() => window.__pinfold.store.dump().setting.historyDays)).toBe('0');
	await button(page, 'Change how long they are kept').click();
	await button(page, 'Turn off Recently viewed').click();
	await page.getByRole('heading', { name: 'Recently viewed is off' }).waitFor();
	expect(await stored(page, 'history')).toEqual([]);
	await closed(page);
	await page.getByRole('navigation').getByRole('button', { name: 'Library' }).click();
	await page.getByRole('link', { name: /^Recently viewed\s*Off/ }).waitFor();
	expect(await stored(page, 'pin')).toHaveLength(248);
	expect(problems).toEqual([]);
	await close();
});

test('a long word in a title gets smaller instead of breaking', async () => {
	const { page, close } = await open('/library', mockLibrary, { locale: 'fr-FR', textScale: 2 });
	const lines = () => page.locator('h1').evaluate((h) => {
		const words = document.createRange();
		words.selectNodeContents(h);
		return new Set([...words.getClientRects()].map((r) => Math.round(r.top))).size;
	});
	await page.getByRole('heading', { level: 1, name: 'Bibliothèque' }).waitFor();
	await expect.poll(lines).toBe(1);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
	await close();
});

test('a shared link opens at once; when it is gone there is nothing to try again', async () => {
	const link = `https://pinfold.deutsia.com/#${'a'.repeat(22)}`;
	const { page, close } = await open('/import');
	const answer = (status: number) => page.evaluate((status) => { window.__pinfold.router.handler = () => ({ status, body: '' }); }, status);
	const get = async () => {
		await page.getByLabel('Link or code').fill(link);
		await button(page, 'Continue').click();
	};
	await answer(404);
	await get();
	await page.getByText('This collection is no longer there. Ask for a new link.').waitFor();
	expect(await button(page, 'Try again').count()).toBe(0);
	await button(page, 'Go back').last().click();
	await answer(500);
	await get();
	await page.getByText("The collection can't be loaded right now.").waitFor();
	await button(page, 'Try again').waitFor();
	await close();
});

test('hidden pins and people still show in the library', async () => {
	const seed = seedOf({ pins: 4 });
	const person = { kind: 'person', person: { username: 'birch', name: 'Birch', avatar: null } };
	seed.store!.push({ ns: 'hidden', k: 'person:birch', v: JSON.stringify({ order: 1, value: person }) });
	const { page, close } = await app.open('/library/all', { seed });
	await expect.poll(() => page.locator('main li a').count()).toBe(4);
	expect(await page.getByText('Hidden.').count()).toBe(0);
	await close();
});

test('a file is shown before anything is saved, and lands in the library once', async () => {
	const { page, problems, close } = await open('/library');
	await go(page, 'Backup and import');
	await page.evaluate((t) => (window.__pinfold.device.importText = t), collectionFile(60, 'Kitchen'));
	await button(page, 'Open a shared file').click();
	await page.getByRole('heading', { name: 'Kitchen', exact: true }).waitFor();
	await page.getByText('60 pictures', { exact: true }).waitFor();
	await page.locator('main img').first().waitFor();
	expect(await stored(page, 'collection')).toHaveLength(5);
	expect(await page.evaluate(() => window.__pinfold.router.requests.length)).toBe(0);

	await page.evaluate(() => (window.__pinfold.store.failWrites = 'STORAGE_FULL'));
	await button(page, 'Save to Library').click();
	await message(page).getByText("Not saved. The phone's storage is full.").waitFor();
	expect(await stored(page, 'pin')).toHaveLength(248);
	await page.evaluate(() => (window.__pinfold.store.failWrites = null));
	await button(page, 'Save to Library').click();
	await page.getByRole('heading', { name: 'Kitchen 2' }).waitFor();
	expect(await stored(page, 'pin')).toHaveLength(260);
	await page.goBack();
	await expect.poll(() => path(page)).toBe('/library');
	expect(await stored(page, 'collection')).toHaveLength(6);
	expect(problems).toEqual([]);
	await close();
});

test('a shared collection can be looked at, and going back from a picture finds it again', async () => {
	const { page, problems, close } = await open('/library');
	await go(page, 'Backup and import');
	await page.evaluate((t) => (window.__pinfold.device.importText = t), collectionFile(60, 'Kitchen'));
	await button(page, 'Open a shared file').click();
	await page.locator('main img').first().waitFor();
	await page.evaluate(() => scrollTo(0, 1500));
	await page.waitForTimeout(200);
	await page.locator('main li a').nth(8).evaluate((a) => (a as HTMLElement).click());
	await expect.poll(() => path(page)).toMatch(/^\/pin\//);
	await page.goBack();
	await page.getByRole('heading', { name: 'Kitchen', exact: true }).waitFor();
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(1500);
	expect(await stored(page, 'collection')).toHaveLength(5);
	expect(problems).toEqual([]);
	await close();
});

/** Opens a file with a collection while the app does not know yet whether an instance is on. `known` lets it know. */
async function received(plan: SeedPlan) {
	const opened = await open('/library', plan);
	const { page } = opened;
	await go(page, 'Backup and import');
	await page.evaluate((text) => {
		const { device, router } = window.__pinfold;
		device.importText = text;
		router.prefetched.length = 0;
		router.routeWaits = new Promise((done) => Object.assign(window, { letKnow: done }));
	}, collectionFile(60, 'Kitchen'));
	await button(page, 'Open a shared file').click();
	await page.getByRole('heading', { name: 'Kitchen', exact: true }).waitFor();
	await page.waitForTimeout(300);
	const loading = async () => (await page.locator('main img').count()) + (await page.evaluate(() => window.__pinfold.router.prefetched.length));
	return { ...opened, loading, known: () => page.evaluate(() => (window as unknown as { letKnow(): void }).letKnow()) };
}

test('without an instance a shared collection shows its pictures at once, but not before that is known', async () => {
	const { page, problems, loading, known, close } = await received(mockLibrary);
	expect(await loading()).toBe(0);
	expect(await button(page, 'Show pictures').count()).toBe(0);
	// A tap on the blocks loads nothing either.
	await page.locator('.blocks').click({ position: { x: 60, y: 60 } });
	expect(await loading()).toBe(0);
	await known();
	await page.locator('main img').first().waitFor();
	expect(await button(page, 'Show pictures').count()).toBe(0);
	expect(await page.getByText(/They load from/).count()).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

test('with an instance on, the pictures of a shared collection wait for a tap', async () => {
	const { page, loading, known, close } = await received({ ...mockLibrary, instance: true });
	expect(await loading()).toBe(0);
	await known();
	await page.getByText('They load from your instance.').waitFor();
	expect(await loading()).toBe(0);
	await button(page, 'Show pictures').click();
	await page.locator('main img').first().waitFor();
	await close();
});

test('a link is not offered where it cannot work, and the reason is there', async () => {
	const seed = { ...seedOf(mockLibrary), route: { config: { mode: 'instance' as const, base: 'https://pins.example.org', images: 'query' as const } } };
	const { page, close } = await app.open(`/library/${collectionKey(0)}`, { seed });
	const link = button(page, /^Send a link/);
	await button(page, 'More for this collection').click();
	await button(page, /^Share/).click();
	await expect.poll(() => link.innerText()).toContain("Doesn't work while a Binternet instance is on");
	expect(await link.isDisabled()).toBe(true);
	expect(await button(page, /^Send a file/).isDisabled()).toBe(false);
	expect(await page.getByText('an encrypted copy goes to').count()).toBe(0);
	await close();

	const direct = await open(`/library/${collectionKey(0)}`);
	await button(direct.page, 'More for this collection').click();
	await button(direct.page, /^Share/).click();
	await button(direct.page, /^Send a link/).waitFor();
	expect(await button(direct.page, /^Send a link/).isDisabled()).toBe(false);
	await direct.page.context().setOffline(true);
	await expect.poll(() => button(direct.page, /^Send a link/).innerText()).toContain('Needs an internet connection');
	await direct.close();
});

test('what was ticked under All stays ticked when something is done in the other tab', async () => {
	const { page, close } = await open('/library/all', { pins: 12, collections: [['Kitchen', range(0, 6)]] });
	const tab = (name: string) => page.getByRole('tab', { name }).click();
	const tick = (n: number) => page.locator(`[data-pin="${idOf(n)}"] [role=checkbox]`).click();
	const selected = (count: number) => page.getByRole('heading', { name: count ? `${count} selected` : 'Select pictures' }).waitFor();
	await button(page, 'Select').click();
	for (const n of [0, 1, 8]) await tick(n);
	await tab('Not in a collection');
	await tick(7);
	await selected(2);
	await button(page, 'Download selected pictures').click();
	await selected(0);
	await tab('All');
	await selected(2);
	await tab('Not in a collection');
	await tick(9);
	await button(page, 'Add to a collection').click();
	await page.getByRole('dialog').getByRole('button', { name: 'Kitchen' }).click();
	await message(page).getByText('Added 1 picture to Kitchen').waitFor();
	await selected(0);
	await tick(10);
	await button(page, 'Unsave selected pictures').click();
	await message(page).getByText('Unsaved').waitFor();
	await selected(0);
	await tab('All');
	await selected(2);
	// The last ticks end it, as before.
	await button(page, 'Unsave selected pictures').click();
	await button(page, 'Select').waitFor();
	await close();
});

test('a search that was open leaves out AI pictures once a restored backup says so', async () => {
	const { page, close } = await open('/library', { pins: 1, settings: { hideAi: false } });
	const found = JSON.parse(readFileSync(new URL('../harness/fixtures/search_pins_first_page.json', import.meta.url), 'utf8')) as {
		resource_response: { bookmark: string; data: { results: { id?: string; type?: string }[] } };
	};
	const { data } = found.resource_response;
	const one = data.results.find((r) => r.id && r.type !== 'story');
	data.results = range(0, 10).map((i) => ({ ...one, id: String(9000 + i), digital_media_source_type: i % 2 ? 11 : null }));
	found.resource_response.bookmark = '-end-';
	await page.evaluate((body) => {
		window.__pinfold.router.handler = ({ url }) => (url.pathname.includes('BaseSearch') ? { status: 200, contentType: 'application/json', body } : null);
	}, JSON.stringify(found));
	const place = (name: string) => page.locator('nav').getByRole('button', { name }).or(page.locator('nav').getByRole('link', { name })).first().click();
	await place('Search');
	await page.locator('main input').fill('cats');
	await page.keyboard.press('Enter');
	const shown = () => page.locator('main [data-pin]').count();
	await expect.poll(shown).toBe(10);
	await place('Library');
	await page.evaluate((t) => {
		window.__pinfold.device.importText = t;
		const a = Object.assign(document.createElement('a'), { href: '/import' });
		document.querySelector('main')!.append(a);
		a.click();
	}, JSON.stringify({ ...JSON.parse(backupFile()), settings: { hideAi: true } }));
	await button(page, 'Restore a backup').click();
	await page.getByRole('switch').click();
	await button(page, 'Add to my library').click();
	await message(page).getByText(/Backup added/).waitFor();
	await place('Search');
	await expect.poll(shown).toBe(5);
	await close();
});

test('a backup says what is in it, and its settings are only taken when wanted', async () => {
	const settings = async (use: boolean) => {
		const { page, close } = await open('/import');
		await page.evaluate((t) => (window.__pinfold.device.importText = t), backupFile());
		await button(page, 'Restore a backup').click();
		await page.getByRole('heading', { name: 'Your backup' }).waitFor();
		await page.getByText('Made on October 3').waitFor();
		expect((await page.locator('dl').innerText()).replace(/\n+/g, ' ')).toBe('Pictures 60, 52 new Collections 1 Followed 1 Hidden people 1');
		await page.getByText("1 entry couldn't be read and will be left out.").waitFor();
		await page.getByText('Theme: Dark, Color: Sea, Picture size: Large, Show products: Off').waitFor();
		if (use) await page.getByRole('switch').click();
		await button(page, 'Add to my library').click();
		await message(page).getByText('Backup added, with 52 new pictures').waitFor();
		await page.getByRole('link', { name: 'Garden' }).waitFor();
		const dump = await page.evaluate(() => window.__pinfold.store.dump());
		expect(Object.keys(dump.pin)).toHaveLength(300);
		await close();
		return dump.setting;
	};
	expect(await settings(false)).toEqual({});
	expect(await settings(true)).toMatchObject({ theme: '"dark"', accent: '"sea"', tileSize: '"large"', hideShopping: 'true' });
});

test('an empty library offers a backup from another phone first, with its settings', async () => {
	const { page, close } = await open('/library', {});
	await page.getByRole('link', { name: /^Recently viewed\s*Off/ }).waitFor();
	await page.getByRole('link', { name: /Bring back what you saved on another phone/ }).click();
	await page.evaluate((t) => (window.__pinfold.device.importText = t), backupFile());
	expect(await button(page, 'Make a backup').count()).toBe(0);
	await button(page, 'Restore a backup').click();
	expect(await page.getByRole('switch').getAttribute('aria-checked')).toBe('true');
	await button(page, 'Add to my library').click();
	await message(page).getByText('Your library is back').waitFor();
	await close();
});

/** Writes take until the returned function is called. */
async function slowWrites(page: Page) {
	await page.evaluate(() => {
		window.__pinfold.store.writeWaits = new Promise((done) => Object.assign(window, { written: done }));
	});
	return () => page.evaluate(() => (window as unknown as { written(): void }).written());
}

test('who goes on while something is saved stays where they are', async () => {
	const { page, problems, close } = await open('/library');
	const search = page.getByRole('navigation').getByRole('button', { name: 'Search' });
	const stays = async (at: string) => {
		await page.waitForTimeout(400);
		expect(path(page)).toBe(at);
	};
	// A backup
	await go(page, 'Backup and import');
	await page.evaluate((t) => (window.__pinfold.device.importText = t), backupFile());
	await button(page, 'Restore a backup').click();
	let written = await slowWrites(page);
	await button(page, 'Add to my library').click();
	await nativeBack(page);
	await button(page, 'Restore a backup').waitFor();
	await nativeBack(page);
	await expect.poll(() => path(page)).toBe('/library');
	await search.click();
	await page.locator('main input').fill('oak tab');
	await written();
	await message(page).getByText('Backup added, with 52 new pictures').waitFor();
	await stays('/search');
	expect(await page.locator('main input').inputValue()).toBe('oak tab');

	// A collection from somebody else, only as far as the first step
	await page.getByRole('navigation').getByRole('button', { name: 'Library' }).click();
	await go(page, 'Backup and import');
	await page.evaluate((t) => (window.__pinfold.device.importText = t), collectionFile(3, 'Attic'));
	await button(page, 'Open a shared file').click();
	written = await slowWrites(page);
	await button(page, 'Save to Library').click();
	await nativeBack(page);
	await button(page, 'Open a shared file').waitFor();
	await written();
	await message(page).getByText('Attic is in your library').waitFor();
	await stays('/import');

	// A new collection
	await nativeBack(page);
	await button(page, 'New collection').click();
	await page.getByLabel('Name of the collection').fill('Zebra');
	written = await slowWrites(page);
	await button(page, 'Create').click();
	await nativeBack(page);
	await closed(page);
	await written();
	await page.getByRole('link', { name: 'Zebra' }).waitFor();
	await stays('/library');

	// Deleting one, and Back at once
	await go(page, 'Zebra');
	await button(page, 'More for this collection').click();
	written = await slowWrites(page);
	await button(page, /^Delete collection/).click();
	await closed(page);
	await nativeBack(page);
	await expect.poll(() => path(page)).toBe('/library');
	await written();
	await message(page).getByText('Zebra is deleted').waitFor();
	await stays('/library');

	// The write ends while the move back is still under way
	await go(page, 'Attic');
	await button(page, 'More for this collection').click();
	written = await slowWrites(page);
	await button(page, /^Delete collection/).click();
	await closed(page);
	await Promise.all([nativeBack(page), written()]);
	await message(page).getByText('Attic is deleted').waitFor();
	await stays('/library');
	expect(problems).toEqual([]);
	await close();
});

test('why a file could not be opened is said where it can be seen', async () => {
	const { page, close } = await open('/import');
	await page.evaluate(() => (window.__pinfold.device.importText = 'hello'));
	await button(page, 'Open a shared file').click();
	const alert = page.getByRole('alert').filter({ hasText: "isn't a Pinfold file" });
	await alert.waitFor();
	const box = (await alert.boundingBox())!;
	expect(box.y + box.height).toBeLessThanOrEqual(780);
	await close();
});

test('a code from outside asks before each request, and the way back does not import again', async () => {
	const { page, problems, close } = await open('/import?code=abcde');
	await page.getByRole('heading', { name: 'Look for this collection?' }).waitFor();
	await page.getByText('see your internet address', { exact: false }).waitFor();
	const requests = () => page.evaluate(() => window.__pinfold.router.requests.map((r) => r.kind));
	await page.waitForTimeout(200);
	expect(await requests()).toEqual([]);
	await button(page, 'Look for it').click();
	await page.getByText('2 pictures, shared with you').waitFor();
	expect(await requests()).toEqual(['legacy-share', 'api', 'api']);
	expect(await stored(page, 'collection')).toHaveLength(5);
	await button(page, 'Save to Library').click();
	await message(page).getByText('Shared collage is in your library').waitFor();
	expect(await stored(page, 'collection')).toHaveLength(6);
	expect(problems).toEqual([]);
	await close();
});

const KINDS = [
	['OFFLINE', 'No connection.'], ['ROUTE_DOWN', "paste.rs can't be reached right now."], ['TIMEOUT', 'This is taking too long.'],
	['BLOCKED', 'Pictures are paused.'], ['NOT_ALLOWED', "paste.rs sent something Pinfold can't use."]
] as const;
test('every way the code can fail is named', async () => {
	const { page, close } = await app.open('/import?code=abcde', { seed: seedOf({ pins: 1 }) });
	await page.getByText('Like any website, both can see your internet address and what you load.').waitFor();
	for (const [code, text] of KINDS) {
		await page.evaluate((c) => (window.__pinfold.router.failWith = c), code);
		await button(page, /^(Look for it|Try again)$/).click();
		await page.getByText(text).first().waitFor();
		if (code !== 'BLOCKED') continue;
		await page.reload();
		await button(page, 'Look for it').waitFor();
	}
	await close();
});

test('pins of an old code: refused, unreadable and gone pins are told apart, nothing found is lost', async () => {
	const { page, close } = await open('/import?code=abcde');
	const answer = (status: number, body = '') => page.evaluate(([status, body]) => {
		window.__pinfold.router.handler = ({ kind }) =>
			kind === 'legacy-share' ? { status: 200, body: JSON.stringify({ n: 'Old', p: ['11', '12', '13', 'e1_short'] }) } : status === 0 ? null : { status: status as number, body: body as string };
	}, [status, body] as const);
	await answer(403);
	await button(page, 'Look for it').click();
	await page.getByText("Pinterest isn't answering right now.").waitFor();
	await page.getByText('0 of 3 pictures').waitFor();
	await button(page, "Cancel").click();
	await page.getByLabel('Link or code').fill('pinfold://import/abcde');
	await answer(200, '{"x":1}');
	await button(page, 'Continue').click();
	await button(page, 'Look for it').click();
	await page.getByText("Pinfold couldn't read what Pinterest sent.").waitFor();
	await answer(0);
	await button(page, 'Try again').click();
	await page.getByText('3 pictures, shared with you').waitFor();
	await page.getByText("1 entry couldn't be read and will be left out.").waitFor();
	await close();
});

test('an instance cannot fetch old codes, and that is said before anything is sent', async () => {
	const { page, close } = await app.open('/import?code=abcde', {
		seed: { ...seedOf({}), route: { config: { mode: 'instance', base: 'https://pins.example.org', images: 'query' } } }
	});
	await page.getByText("This doesn't work with an instance.").waitFor();
	expect(await button(page, 'Look for it').count()).toBe(0);
	expect(await page.evaluate(() => window.__pinfold.router.requests)).toEqual([]);

	// Once it is off, the page is as it would have been: it says who sees what, and waits for a yes to that.
	await button(page, 'Turn off the instance').click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Turn off' }).click();
	await page.getByText('Like any website, both can see').waitFor();
	expect(await page.evaluate(() => window.__pinfold.router.requests)).toEqual([]);
	await button(page, 'Look for it').click();
	await expect.poll(() => page.evaluate(() => window.__pinfold.router.requests[0]?.kind)).toBe('legacy-share');
	await close();
});

test.each(['light', 'dark', 'black'].flatMap((theme) => [1, 2].map((textScale) => ({ theme, textScale }))))(
	'$theme at $textScale x text: axe, names, control sizes, nothing wider than the screen',
	async ({ theme, textScale }) => {
		const queue = [...SCREENS];
		const found: string[] = [];
		const work = async () => {
			for (let s = queue.shift(); s; s = queue.shift()) {
				const { page, problems, close } = await s.open(app, theme, textScale);
				await page.evaluate(AXE);
				const bad = await page.evaluate(async () => {
					const axe = (window as unknown as { axe: { run(o: object): Promise<{ violations: { id: string; impact: string; nodes: { html: string }[] }[] }> } }).axe;
					const out = (await axe.run({ resultTypes: ['violations'] })).violations
						.filter((v) => ['serious', 'critical'].includes(v.impact))
						.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 160)).join(' | ')}`);
					for (const el of document.querySelectorAll('button, a, input')) {
						const { width, height, right } = el.getBoundingClientRect();
						if (el.closest('[inert]') || width === 0) continue;
						if (width < 47.5 || height < 47.5) out.push(`small ${Math.round(width)}x${Math.round(height)}: ${el.outerHTML.slice(0, 120)}`);
						if (right > innerWidth + 1) out.push(`outside: ${el.outerHTML.slice(0, 120)}`);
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
	}
);
