import type { Page } from 'playwright-core';
import type { Settings } from '../../src/lib/data/model.ts';
import type { Harness, OpenApp } from '../harness/browser.ts';
import { drawnPictures } from '../ui/art.ts';
import { collectionKey, mockLibrary, range, samplePin, seedOf, type SeedPlan } from './seed.ts';

const day = 86_400_000;
const noon = new Date().setHours(0, 0, 1, 0);
const history: SeedPlan = {
	...mockLibrary,
	settings: { history: 'keep' },
	viewed: [...range(0, 4).map((n): [number, number] => [n, noon + n]), ...range(4, 7).map((n): [number, number] => [n, noon - n * 1000 - 5000]), ...range(8, 14).map((n): [number, number] => [n, noon - 3 * day - n]), ...range(14, 60).map((n): [number, number] => [n, noon - (n + 26) * day])]
};
const months: SeedPlan = { ...mockLibrary, saved: (n) => (n < 240 ? Date.UTC(2026, 11, 27, 12) - n * 0.6 * day : -n) };
export const collectionFile = (count = 31, name = 'Kitchen') =>
	JSON.stringify({ app: 'pinfold', format: 2, kind: 'collection', name, pins: range(200, 200 + count).map((n) => samplePin(n)) });
export const backupFile = () =>
	JSON.stringify({
		app: 'pinfold', format: 2, kind: 'backup',
		pins: [...range(240, 300).map((n) => ({ pin: samplePin(n), rank: 1000 - n })), { pin: { id: 'broken' }, rank: 1 }],
		collections: [{ id: 'x1', name: 'Garden', pinIds: [samplePin(240).id], createdAt: 1, updatedAt: 1 }],
		follows: [{ kind: 'topic', key: 'topic:x', topic: { id: null, name: 'gardens' }, addedAt: 1 }],
		hiddenPins: [], hiddenPeople: [{ username: 'someone', name: 'Someone', avatar: null }],
		madeAt: Date.UTC(2026, 9, 3, 12),
		settings: { theme: 'dark', accent: 'sea', tileSize: 'large', hideShopping: true }
	});

export interface ScreenShot { name: string; open(app: Harness, theme: string, textScale: number): Promise<OpenApp> }

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
async function pick(page: Page, text: string) {
	await page.evaluate((t) => (window.__pinfold.device.importText = t), text);
	await button(page, /^(Open a shared file|Restore a backup)$/).last().click();
}

function screen(name: string, path: string, plan: SeedPlan, then?: (page: Page) => Promise<unknown>): ScreenShot {
	return {
		name,
		async open(app, theme, textScale) {
			const look = { theme: theme as Settings['theme'], reduceMotion: true };
			const opened = await app.open('/settings', { seed: seedOf({ ...plan, settings: { ...plan.settings, ...look } }), textScale });
			const { page } = opened;
			await drawnPictures(page);
			await page.goto(app.origin + path);
			await page.locator('main :is(li, p, h2, button)').first().waitFor();
			await then?.(page);
			await page.waitForTimeout(450);
			return opened;
		}
	};
}
const select = async (page: Page) => {
	await button(page, 'Select').click();
	for (const n of [0, 2, 3]) await page.getByRole('checkbox').nth(n).click();
};
const kitchen = `/library/${collectionKey(0)}`;

/** Every state of the library and import screens. Used for the accessibility checks and for screenshots. */
export const SCREENS: ScreenShot[] = [
	screen('library', '/library', mockLibrary),
	screen('library-end', '/library', mockLibrary, (p) => p.evaluate(() => scrollTo(0, 9999))),
	screen('library-empty', '/library', {}),
	screen('library-new', '/library', mockLibrary, (p) => button(p, 'New collection').click()),
	screen('collection', kitchen, mockLibrary),
	screen('collection-long-name', `/library/${collectionKey(3)}`, mockLibrary),
	screen('collection-empty', `/library/${collectionKey(4)}`, mockLibrary),
	screen('collection-gone', '/library/not-there', mockLibrary),
	screen('collection-more', kitchen, mockLibrary, (p) => button(p, 'More for this collection').click()),
	screen('collection-pin', kitchen, mockLibrary, (p) => button(p, /^Actions for/).first().evaluate((b) => (b as HTMLElement).click())),
	screen('select', kitchen, mockLibrary, select),
	screen('select-none', kitchen, mockLibrary, (p) => button(p, 'Select').click()),
	screen('select-add', kitchen, mockLibrary, async (p) => {
		await select(p);
		await button(p, 'Move to another collection').click();
	}),
	screen('add-pictures', `/library/${collectionKey(4)}`, mockLibrary, async (p) => {
		await button(p, 'Add pictures').click();
		await p.getByRole('checkbox').nth(1).click();
	}),
	screen('add-leave', `/library/${collectionKey(4)}`, mockLibrary, async (p) => {
		await button(p, 'Add pictures').click();
		await p.getByRole('checkbox').nth(1).click();
		await button(p, 'Close').click();
	}),
	screen('not-in-a-collection', '/library/all', mockLibrary, (p) => p.getByRole('tab', { name: 'Not in a collection' }).click()),
	screen('all-months', '/library/all', months),
	screen('all-months-scrolled', '/library/all', months, (p) => p.evaluate(() => scrollTo(0, 1500))),
	screen('select-unsave', '/library/all', mockLibrary, async (p) => {
		await button(p, 'Select').click();
		await button(p, 'Select all').click();
		await button(p, 'Unsave selected pictures').click();
	}),
	screen('unsaved', '/library/all', mockLibrary, async (p) => {
		await select(p);
		await button(p, 'Unsave selected pictures').click();
	}),
	screen('removed', kitchen, mockLibrary, async (p) => {
		await select(p);
		await button(p, 'Remove selected pictures').click();
	}),
	screen('search', '/library/search?q=tulips', { ...mockLibrary, collections: [['Tulips', [1, 4]], ...mockLibrary.collections!] }),
	screen('search-start', '/library/search', mockLibrary),
	screen('search-nothing', '/library/search?q=submarine', mockLibrary),
	screen('recent', '/library/recent', history),
	screen('recent-off', '/library/recent', mockLibrary),
	screen('recent-on', '/library/recent', { ...mockLibrary, settings: { history: 'keep' } }),
	screen('recent-how-long', '/library/recent', history, (p) => button(p, 'Change how long they are kept').click()),
	screen('recent-cleared', '/library/recent', history, (p) => button(p, 'Clear').click()),
	screen('share', kitchen, mockLibrary, async (p) => {
		await button(p, 'More for this collection').click();
		await button(p, /^Share/).click();
		await button(p, /^Send a link/).waitFor();
	}),
	screen('import', '/import', mockLibrary),
	screen('import-empty', '/import', {}),
	screen('import-made', '/import', { ...mockLibrary, settings: { lastBackup: Date.now() } }),
	screen('import-file', '/import', mockLibrary, (p) => pick(p, collectionFile())),
	screen('import-file-shown', '/import', mockLibrary, async (p) => {
		await pick(p, collectionFile());
		await button(p, 'Show pictures').click();
		await p.locator('[data-pin]').first().waitFor();
	}),
	screen('import-backup', '/import', mockLibrary, (p) => pick(p, backupFile())),
	screen('import-wrong', '/import', mockLibrary, (p) => pick(p, 'hello')),
	screen('import-code', '/import?code=abcde', mockLibrary),
	screen('import-down', '/import?code=abcde', mockLibrary, async (p) => {
		await p.evaluate(() => (window.__pinfold.router.failWith = 'ROUTE_DOWN'));
		await button(p, 'Look for it').click();
	}),
	screen('import-pins', '/import?code=abcde', mockLibrary, async (p) => {
		await button(p, 'Look for it').click();
		await button(p, 'Save to Library').waitFor();
	})
];
