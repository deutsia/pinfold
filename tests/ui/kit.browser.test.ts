import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { FullPagedList } from '../../src/lib/list/index.ts';
import type { Pin } from '../../src/lib/api/types.ts';
import { startHarness, type Harness, type OpenOptions } from '../harness/browser.ts';
import { drawnPictures } from './art.ts';

declare global {
	interface Window {
		__kit: { calls: number[]; list: FullPagedList<Pin>; leave(): void; back(): void; choose(): void; save(n: number): Promise<unknown>; toast(t: string): void };
	}
}

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

let app: Harness;
beforeAll(async () => {
	app = await startHarness();
});
afterAll(() => app?.close());

/** The page behind the kit loads nothing. */
const BEHIND = '/settings/donate';
const showKit = async (page: Page) => {
	await page.getByRole('heading', { name: 'Monero' }).waitFor();
	// As text, because vitest rewrites import() in functions.
	await page.evaluate(`void import('/_app/kit.js').then((kit) => kit.openKit())`);
	await page.waitForFunction(() => '__kit' in window);
};
async function kit(query: string, options?: OpenOptions) {
	const opened = await app.open(`${BEHIND}?${query}`, options);
	await showKit(opened.page);
	return opened;
}
const settle = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
const tops = (page: Page) =>
	page.evaluate(() => Object.fromEntries([...document.querySelectorAll('li [data-pin]')].map((t) => {
		const r = t.getBoundingClientRect();
		return [(t as HTMLElement).dataset.pin!, [r.left, r.top + scrollY, r.width, r.height].map(Math.round).join()];
	})));

test('5,000 pins with repeats: at most 40 tiles, nothing placed ever moves, reading order is list order', async () => {
	const { page, problems, close } = await kit('view=grid&total=5000&page=250&overlap=20');
	await page.locator('li').first().waitFor();
	const placed: Record<string, string> = {};
	let most = 0;
	for (let step = 0; step < 400; step++) {
		const state = await page.evaluate(() => ({
			phase: window.__kit.list.phase,
			count: window.__kit.list.items.length,
			below: document.documentElement.scrollHeight - scrollY - innerHeight,
			order: [...document.querySelectorAll('li')].map((l) => Number(l.getAttribute('aria-posinset')))
		}));
		most = Math.max(most, state.order.length);
		expect(state.order).toEqual([...state.order].sort((a, b) => a - b));
		for (const [id, at] of Object.entries(await tops(page))) {
			expect(placed[id] ?? at).toBe(at);
			placed[id] = at;
		}
		if (state.phase === 'end' && state.below < 5) {
			expect(state.count).toBe(5000);
			break;
		}
		await page.evaluate(() => scrollBy(0, innerHeight * 6));
		await settle(page);
	}
	expect(await page.evaluate(() => [window.__kit.list.phase, document.documentElement.scrollHeight - scrollY - innerHeight < 5])).toEqual(['end', true]);
	expect(most).toBeGreaterThan(8);
	expect(most).toBeLessThanOrEqual(40);
	expect(await page.locator('*').count()).toBeLessThan(700);
	// Back up over what was unmounted: the same places as before.
	await page.evaluate(() => scrollTo(0, 0));
	await settle(page);
	for (const [id, at] of Object.entries(await tops(page))) expect(placed[id]).toBe(at);
	expect(problems).toEqual([]);
	await close();
});

test('every point on the screen is covered while scrolling: no holes', async () => {
	const { page, close } = await kit('view=grid&total=500&page=500');
	await page.locator('li').first().waitFor();
	for (const y of [0, 3000, 9000, 20000]) {
		await page.evaluate((y) => scrollTo(0, y), y);
		await settle(page);
		const holes = await page.evaluate(() => {
			let n = 0;
			for (let py = 100; py < innerHeight; py += 16) {
				for (const x of [90, 270]) {
					const here = [-10, 10].some((d) => document.elementFromPoint(x, Math.min(innerHeight - 1, py + d))?.closest('li'));
					if (!here) n++;
				}
			}
			return n;
		});
		expect(holes).toBe(0);
	}
	await close();
});

test('pictures: only near ones are asked for, 6 at a time, and coming back needs nothing far away', async () => {
	const { page, close } = await app.open(BEHIND);
	let running = 0;
	let most = 0;
	const asked = new Set<string>();
	await page.route('**/_pf/**', async (route) => {
		most = Math.max(most, ++running);
		asked.add(route.request().url());
		await new Promise((r) => setTimeout(r, 40));
		running--;
		await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="474" height="600"/>' }).catch(() => {});
	});
	await page.goto(`${app.origin}${BEHIND}?view=grid&total=300&page=300`);
	await showKit(page);
	await expect.poll(() => page.locator('img.shown').count()).toBeGreaterThan(8);
	await page.waitForTimeout(600);
	expect(most).toBeLessThanOrEqual(6);
	expect(asked.size).toBeLessThanOrEqual(40);
	expect([...asked].every((u) => u.includes('/474x/'))).toBe(true);
	const ahead = await page.evaluate(() => window.__pinfold.router.prefetched);
	expect(ahead.length).toBeGreaterThan(0);
	expect(ahead.every((u) => u.startsWith('https://i.pinimg.com/474x/'))).toBe(true);
	await close();
});

test('a failure while loading more leaves the grid; one tap goes on', async () => {
	const { page, close } = await kit('view=grid&total=100&page=25&failAt=3');
	await page.locator('li').first().waitFor();
	const retry = page.getByRole('button', { name: 'Try again' });
	await expect.poll(async () => {
		await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
		return retry.count();
	}).toBe(1);
	expect(await page.evaluate(() => window.__kit.list.items.length)).toBe(50);
	expect(await page.evaluate(() => window.__kit.calls)).toEqual([1, 2, 3]);
	await retry.click();
	await expect.poll(() => page.evaluate(() => window.__kit.list.items.length)).toBeGreaterThanOrEqual(75);
	await close();
});

test('going back restores pages, position and focus', async () => {
	const { page, problems, close } = await kit('view=grid&total=300&page=100&stay');
	await page.locator('li').first().waitFor();
	await page.evaluate(() => scrollTo(0, 5000));
	await settle(page);
	const tile = page.locator('li a').filter({ visible: true }).nth(12);
	const id = await tile.evaluate((a) => a.closest<HTMLElement>('[data-pin]')!.dataset.pin);
	await tile.evaluate((a) => (a as HTMLElement).click());
	const before = await page.evaluate(() => ({ y: scrollY, calls: window.__kit.calls.length }));
	await page.evaluate(() => window.__kit.leave());
	await page.getByRole('heading', { name: 'Elsewhere' }).waitFor();
	await page.evaluate(() => {
		scrollTo(0, 0);
		window.__kit.back();
	});
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(before.y);
	await expect.poll(() => page.evaluate(() => document.activeElement?.closest<HTMLElement>('[data-pin]')?.dataset.pin)).toBe(id);
	expect(await page.evaluate(() => window.__kit.calls.length)).toBe(before.calls);
	expect(problems).toEqual([]);
	await close();
});

test('turning the phone keeps the first picture on the screen', async () => {
	const { page, close } = await kit('view=grid&total=400&page=400');
	await page.locator('li').first().waitFor();
	await page.evaluate(() => scrollTo(0, 9000));
	await settle(page);
	const first = () => page.evaluate(() => {
		const all = [...document.querySelectorAll('li')].map((l) => ({ n: Number(l.getAttribute('aria-posinset')), r: l.getBoundingClientRect() }));
		return all.filter((t) => t.r.bottom > 0).sort((a, b) => a.n - b.n).map((t) => [t.n, Math.round(t.r.top)])[0];
	});
	const [n, y] = await first();
	await page.setViewportSize({ width: 780, height: 360 });
	await page.waitForTimeout(200);
	const now = await page.evaluate((n) => document.querySelector(`li[aria-posinset="${n}"]`)?.getBoundingClientRect().top, n);
	expect(Math.abs((now ?? 1e9) - y)).toBeLessThanOrEqual(2);
	await close();
});

test('holding a tile opens the actions above the bar; hiding closes the gap, and Undo brings everything back', async () => {
	const { page, context, problems, close } = await kit('view=home');
	await page.locator('li a').first().waitFor();
	const before = await tops(page);
	const id = await page.locator('li').nth(1).locator('[data-pin]').getAttribute('data-pin');
	const box = (await page.locator('li').nth(1).boundingBox())!;
	const touch = await context.newCDPSession(page);
	const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
	const sheet = page.getByRole('dialog');
	await sheet.waitFor();
	await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await page.waitForTimeout(300);
	expect(await sheet.count()).toBe(1);
	expect(new URL(page.url()).pathname).toBe(BEHIND);
	expect(await page.evaluate(() => !!document.elementFromPoint(180, innerHeight - 30)?.closest('[role=dialog]'))).toBe(true);

	await sheet.getByRole('button', { name: 'Hide this picture' }).click();
	await sheet.waitFor({ state: 'detached' });
	await expect.poll(() => page.locator(`[data-pin="${id}"]`).count()).toBe(0);
	await page.locator('.toast').getByText('Picture hidden').waitFor();
	await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
	await expect.poll(() => tops(page)).toEqual(before);
	expect(problems).toEqual([]);
	await close();
});

test('pulling down at the top refreshes, a short pull does not, and nothing happens lower down', async () => {
	const { page, context, close } = await kit('view=grid&total=100&page=50');
	await page.locator('li').first().waitFor();
	const touch = await context.newCDPSession(page);
	const pull = async (from: number, to: number) => {
		await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 180, y: from }] });
		for (let i = 1; i <= 8; i++) {
			await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 180, y: from + ((to - from) * i) / 8 }] });
		}
		await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
		await page.waitForTimeout(100);
		return page.evaluate(() => window.__kit.calls);
	};
	const before = (await page.evaluate(() => window.__kit.calls)).length;
	expect(await pull(200, 250)).toHaveLength(before);
	expect((await pull(200, 400)).slice(before)[0]).toBe(1);
	await page.waitForTimeout(500);
	const refreshed = (await page.evaluate(() => window.__kit.calls)).length;
	await page.evaluate(() => scrollTo(0, 3000));
	await page.waitForTimeout(500);
	const calls = await pull(200, 400);
	expect(calls.slice(refreshed)).not.toContain(1);
	await close();
});

test('with reduced motion the fold is there at once', async () => {
	const { page, close } = await kit('view=home&still');
	await page.locator('li a').first().waitFor();
	const clip = await page.evaluate(async () => {
		await window.__kit.save(0);
		await Promise.resolve();
		return getComputedStyle(document.querySelector('.face')!).clipPath;
	});
	expect(clip).toContain('26px');
	await close();
});

const VIEWS = ['home', 'search', 'detail', 'library', 'privacy', 'controls', 'states', 'actions', 'picker', 'link', 'confirm', 'choose'];
const THEMES = ['light', 'dark', 'black'];

test.each(THEMES.flatMap((theme) => [1, 2].map((textScale) => ({ theme, textScale }))))(
	'$theme at $textScale x text: axe, control sizes, nothing wider than the screen',
	async ({ theme, textScale }) => {
		const queue = [...VIEWS];
		const found: string[] = [];
		const work = async () => {
			for (let view = queue.shift(); view; view = queue.shift()) {
				const { page, problems, close } = await kit(`view=${view}&theme=${theme}&saved&still`, { textScale });
				await drawnPictures(page);
				await page.waitForTimeout(350);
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
				found.push(...[...bad, ...problems].map((b) => `${view}: ${b}`));
				await close();
			}
		};
		await Promise.all([work(), work(), work()]);
		expect(found).toEqual([]);
	}
);
