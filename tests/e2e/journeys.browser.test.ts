// Whole journeys through the app as one product, from the first start to the next one.
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { FakeSeed } from '../../src/lib/native/fake/control.ts';
import type { Ns, Op } from '../../src/lib/native/store.ts';
import { settled, startHarness, type Harness } from '../harness/browser.ts';

let app: Harness;
beforeAll(async () => {
	app = await startHarness();
});
afterAll(() => app?.close());

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const link = (page: Page, name: string | RegExp) => page.getByRole('link', { name });
const place = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name }).click();
const path = (page: Page) => new URL(page.url()).pathname;
const says = (page: Page, text: string | RegExp) => page.locator('.toast').getByText(text).waitFor();
const requests = (page: Page) => page.evaluate(() => window.__pinfold.router.requests.map((r) => ({ ...r })));
const back = (page: Page) => page.evaluate(() => history.back());
const arrive = (page: Page, wanted: string | RegExp) =>
	expect.poll(() => path(page), { timeout: 5000 })[typeof wanted === 'string' ? 'toBe' : 'toMatch'](wanted as string);
const pins = (page: Page) => page.locator('main li[aria-posinset] a');
const rows = async (page: Page, ns: Ns) => Object.keys((await page.evaluate(() => window.__pinfold.store.dump()))[ns]);
const row = (k: string, v: unknown): Op => ({ ns: 'setting', k, v: JSON.stringify(v) });
const USED: FakeSeed = { store: [row('onboarded', true)] };

/** What the phone has kept, as the start of the next run. */
async function kept(page: Page, route: FakeSeed['route'] = { config: { mode: 'direct' } }): Promise<FakeSeed> {
	const dump = await page.evaluate(() => window.__pinfold.store.dump());
	return {
		route,
		store: Object.entries(dump).flatMap(([ns, all]) => Object.entries(all).map(([k, v]): Op => ({ ns: ns as Ns, k, v })))
	};
}

test('from the first start to a collection, and all of it is there the next time', async () => {
	const { page, problems, close } = await app.open('/', { seed: { route: { config: null, blocked: 'unset' } } });
	await page.getByRole('heading', { name: 'Find pictures you love, ad free' }).waitFor();
	await page.waitForTimeout(300);
	expect(await requests(page)).toEqual([]);
	await button(page, 'Get started').click();
	await button(page, 'Follow Ceramics').click();
	await button(page, 'Follow 1 topic').click();
	await page.getByRole('heading', { level: 1, name: 'Home' }).waitFor();

	await pins(page).first().click();
	await arrive(page, /^\/pin\//);
	const pin = path(page).split('/')[2];
	await settled(page);
	await button(page, 'Save').click();
	await button(page, 'Saved. Add to collection').click();
	await page.getByLabel('Name of the collection').fill('Shelf ideas');
	await button(page, 'Create and add').click();
	await page.getByRole('dialog').waitFor({ state: 'detached' });

	// One pin leads to the next, and Back finds each of them again.
	await page.getByRole('list', { name: 'More like this' }).getByRole('link').first().click();
	await expect.poll(() => path(page)).not.toBe(`/pin/${pin}`);
	await back(page);
	await arrive(page, `/pin/${pin}`);
	// Further down the bar at the top has the same button.
	await button(page, 'Saved in Shelf ideas. Change').first().waitFor();
	await back(page);
	await arrive(page, '/');

	await place(page, 'Library');
	await link(page, 'Shelf ideas').click();
	await expect.poll(() => pins(page).count()).toBe(1);
	expect(await pins(page).first().getAttribute('href')).toBe(`/pin/${pin}`);
	expect(problems).toEqual([]);
	const seed = await kept(page);
	await close();

	const next = await app.open('/', { seed });
	await next.page.getByRole('heading', { level: 1, name: 'Home' }).waitFor();
	await place(next.page, 'Library');
	await link(next.page, 'Shelf ideas').click();
	await expect.poll(() => pins(next.page).count()).toBe(1);
	expect(next.problems).toEqual([]);
	await next.close();
});

test('search, a board, its owner: follow and hide, and take both back in the settings', async () => {
	const { page, problems, close } = await app.open('/', { seed: USED });
	await place(page, 'Search');
	await page.getByRole('searchbox').fill('ceramics');
	await page.getByRole('searchbox').press('Enter');
	await arrive(page, '/search/results');
	await page.getByRole('tab', { name: 'Boards' }).click();
	await page.locator('main a[href^="/board/"]').first().click();
	await arrive(page, /^\/board\//);
	await button(page, /^Follow /).click();
	await button(page, /^Following /).waitFor();
	expect(await rows(page, 'follow')).toHaveLength(1);

	await page.locator('main a[href^="/person/"]').first().click();
	await arrive(page, /^\/person\//);
	await button(page, 'More actions').click();
	await button(page, /^Hide everything from/).click();
	await expect.poll(async () => (await rows(page, 'hidden')).length).toBe(1);

	// The bar still knows where each place was.
	await place(page, 'Library');
	await arrive(page, '/library');
	await link(page, 'Open settings').click();
	// Library has a link of the same name.
	await arrive(page, '/settings');
	await link(page, /^Following/).click();
	await button(page, /^Unfollow/).click();
	await expect.poll(async () => (await rows(page, 'follow')).length).toBe(0);
	await button(page, 'Go back').click();
	await link(page, /^Hidden/).click();
	await button(page, /^Stop hiding/).first().click();
	await expect.poll(async () => (await rows(page, 'hidden')).length).toBe(0);
	await button(page, 'Go back').click();
	await button(page, 'Go back').click();
	await arrive(page, '/library');
	await place(page, 'Search');
	await arrive(page, /^\/person\//);
	expect(problems).toEqual([]);
	await close();
});

test('with an instance on, nothing goes to Pinterest, and what the instance cannot do is said', async () => {
	const { page, problems, close } = await app.open('/', { seed: USED });
	await pins(page).first().waitFor();
	await place(page, 'Library');
	await link(page, 'Open settings').click();
	await link(page, /^Binternet instance Off/).click();
	await button(page, 'Another instance').click();
	await page.getByRole('textbox', { name: 'Address' }).fill('https://binternet.example.org');
	const before = (await requests(page)).length;
	await button(page, 'Use this instance').click();
	await says(page, 'Now using binternet.example.org');
	await button(page, 'Go back').click();
	await link(page, /^Binternet instance binternet\.example\.org/).waitFor();
	await button(page, 'Go back').click();
	await arrive(page, '/library');
	await place(page, 'Search');
	await page.getByRole('searchbox').fill('ceramics');
	await page.getByRole('searchbox').press('Enter');
	await pins(page).first().waitFor();
	const sent = (await requests(page)).slice(before);
	expect(sent.length).toBeGreaterThan(0);
	for (const r of sent) expect(r).toEqual({ kind: 'instance-search', url: expect.stringMatching(/^https:\/\/binternet\.example\.org\//) });

	expect(await page.getByRole('tab', { name: 'Boards' }).count()).toBe(0);
	await page.evaluate(() => window.__pinfold.device.emitIncoming({ kind: 'link', value: 'https://www.pinterest.com/alder/spring-table/' }));
	await page.getByText("This doesn't work with an instance.").waitFor();
	expect((await requests(page)).every((r, i) => i < before || r.kind === 'instance-search')).toBe(true);
	expect(problems).toEqual([]);
	await close();
});

test('a backup from one phone makes the same library on another, and is shown before anything is added', async () => {
	const first = await app.open('/', { seed: USED });
	await pins(first.page).first().click();
	await button(first.page, 'Save').click();
	await expect.poll(async () => (await rows(first.page, 'pin')).length).toBe(1);
	const saved = await rows(first.page, 'pin');
	await back(first.page);
	await place(first.page, 'Library');
	await link(first.page, 'Open settings').click();
	await link(first.page, /^Backup and import/).click();
	await button(first.page, 'Make a backup').click();
	await says(first.page, 'Backup saved');
	const text = await first.page.evaluate(
		() => (window.__pinfold.device.calls.find((c) => c.method === 'exportFile')!.args as { text: string }).text
	);
	expect(first.problems).toEqual([]);
	await first.close();

	const { page, problems, close } = await app.open('/library', { seed: USED });
	await page.evaluate((t) => (window.__pinfold.device.importText = t), text);
	await link(page, 'Open settings').click();
	await link(page, /^Backup and import/).click();
	await arrive(page, '/import');
	await button(page, 'Restore a backup').click();
	await page.getByRole('heading', { name: 'Your backup' }).waitFor();
	expect(await rows(page, 'pin')).toEqual([]);
	await button(page, 'Add to my Library').click();
	await expect.poll(() => rows(page, 'pin')).toEqual(saved);
	expect(problems).toEqual([]);
	await close();
});

test('a link from another app opens the pin, and Back returns to what was on the screen', async () => {
	const { page, problems, close } = await app.open('/library', { seed: USED });
	await page.getByRole('heading', { level: 1, name: 'Library' }).waitFor();
	await page.evaluate(() => window.__pinfold.device.emitIncoming({ kind: 'text', value: 'https://www.pinterest.com/pin/23292123068924021/' }));
	await arrive(page, '/pin/23292123068924021');
	await button(page, 'Save').click();
	await back(page);
	await arrive(page, '/library');
	await link(page, 'All saved').click();
	await expect.poll(() => pins(page).count()).toBe(1);
	expect(problems).toEqual([]);
	await close();
});
