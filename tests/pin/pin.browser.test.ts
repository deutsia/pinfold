import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { CDPSession, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { nativeBack, settled, startHarness, type Harness } from '../harness/browser.ts';
import { seedOf } from '../library/seed.ts';
import { follow, idOf, openFromTile, rawPin, script, slides, START, video } from './raw.ts';

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

let app: Harness;
beforeAll(async () => {
	app = await startHarness();
});
afterAll(() => app?.close());

/** True when a loaded picture is really painted in the stage. */
const stageShows = (page: Page) =>
	page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>('.stage img')].some((i) => i.complete && i.naturalWidth > 0 && getComputedStyle(i).opacity === '1'));
const zoomOf = (page: Page) =>
	page.evaluate(() => {
		const m = new DOMMatrix(getComputedStyle(document.querySelector('[data-here] > .picture')!).transform);
		return { s: Math.round(m.a * 100) / 100, x: Math.round(m.e), y: Math.round(m.f) };
	});

type P = [number, number];
async function touch(cdp: CDPSession, frames: P[][], stepMs = 16) {
	const points = (f: P[]) => f.map(([x, y], id) => ({ x, y, id }));
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(frames[0]) });
	for (const f of frames.slice(1)) {
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(f) });
		await new Promise((r) => setTimeout(r, stepMs));
	}
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
const line = (a: P, b: P, n = 8): P[][] => Array.from({ length: n + 1 }, (_, i) => [[a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]]);

test.each(['OFFLINE', 'ROUTE_DOWN', 'TIMEOUT', 'BLOCKED', 'NOT_ON_ROUTE', 404, 403, 500] as const)('%s for details and related pins: the picture of the tile is there', async (failure) => {
	const tile = rawPin(1, { id: '700000000055' });
	const { page, problems, close } = await openFromTile(app, tile, { pin: failure, related: failure });
	await expect.poll(() => stageShows(page)).toBe(true);
	expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Tulips in a stoneware jug');
	const spoken = page.locator('main [role=alert], main [role=status]').filter({ hasText: /\w/ });
	await expect.poll(() => spoken.count()).toBeGreaterThan(0);
	// The same reason is not told twice.
	expect(await page.getByRole('button', { name: /Try again/ }).count()).toBeLessThanOrEqual(1);
	if (failure === 404) expect(await page.getByText('This picture is no longer on Pinterest.').count()).toBe(1);
	expect(await stageShows(page)).toBe(true);
	expect(problems).toEqual([]);
	await close();
});

test('an answer that cannot be read: the picture stays and the page says what happened', async () => {
	const { page, problems, close } = await openFromTile(app, rawPin(1, { id: '700000000055' }), { pin: { images: 5 }, related: [] });
	await page.getByText("Pinfold couldn't read what Pinterest sent.").waitFor();
	await expect.poll(() => stageShows(page)).toBe(true);
	expect(problems).toEqual([]);
	await close();
});

test('the larger picture fails: the one from the tile stays, without a retry sign over it', async () => {
	const { page, close } = await openFromTile(app, rawPin(1), { broken: /\/(?:736|1500)x\// });
	await expect.poll(() => stageShows(page)).toBe(true);
	// All tries are over after 3.3 s.
	await page.waitForTimeout(3800);
	const sizes = await page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>('.stage img')].map((i) => /\d+x(?=\/)/.exec(i.src)?.[0]));
	expect([...new Set(sizes)]).toEqual(['474x']);
	expect(await stageShows(page)).toBe(true);
	expect(await page.locator('.stage').getByRole('button', { name: /retry/ }).count()).toBe(0);
	await close();
});

test('nothing loads at all: one tap tries again', async () => {
	const { page, close } = await openFromTile(app, rawPin(1, { carousel_data: slides(1, 3) }), { broken: /sample3/ });
	await page.getByRole('button', { name: 'Next picture' }).click();
	const retry = page.locator('.stage').getByRole('button', { name: /retry/ });
	await retry.waitFor({ timeout: 8000 });
	await page.unroute(/sample3/);
	await retry.click();
	await page.locator('.place').nth(1).locator('img.shown').first().waitFor({ state: 'attached' });
	await close();
});

test('details that arrive later do not move or blank the picture, in any frame', async () => {
	const { page, close } = await openFromTile(app, rawPin(1, { id: '700000000055', description: '' }), {
		pin: rawPin(1, { description: 'Arrived later.' }),
		delayMs: 700
	});
	await expect.poll(() => stageShows(page)).toBe(true);
	expect(await page.getByText('Arrived later.').count()).toBe(0);
	await page.evaluate(() => {
		const seen: string[] = [];
		Object.assign(window, { __frames: seen });
		const look = () => {
			const box = document.querySelector('.stage')!.getBoundingClientRect();
			const painted = [...document.querySelectorAll<HTMLImageElement>('.stage img')].some((i) => i.complete && i.naturalWidth > 0 && getComputedStyle(i).opacity === '1');
			seen.push(`${painted} ${box.top} ${box.height}`);
			requestAnimationFrame(look);
		};
		look();
	});
	await page.getByText('Arrived later.').waitFor();
	await page.waitForTimeout(300);
	const frames = await page.evaluate(() => (window as unknown as { __frames: string[] }).__frames);
	expect(frames.length).toBeGreaterThan(5);
	expect([...new Set(frames)]).toEqual(['true 0 432']);
	await close();
});

test('details that arrive later do not move the pictures below that are being looked at', async () => {
	const { page, close } = await openFromTile(app, rawPin(1, { id: '700000000055', description: '' }), {
		pin: rawPin(1, { description: 'Arrived later. '.repeat(20) }),
		delayMs: 1500
	});
	const top = () => page.evaluate(() => Math.round(document.querySelector('main h2')!.getBoundingClientRect().top));
	await page.waitForTimeout(300);
	await page.evaluate(() => scrollTo(0, 900));
	const before = await top();
	await page.getByText('Arrived later.').first().waitFor({ state: 'attached' });
	await page.waitForTimeout(300);
	expect(Math.abs((await top()) - before)).toBeLessThan(2);
	await close();
});

test('ten pictures further the way back still leads to the same place in the results', async () => {
	const { page, close } = await app.open('/search/results?q=cups', { seed: seedOf({ settings: { onboarded: true } }) });
	const tile = page.locator('main [data-pin]');
	await tile.first().waitFor();
	for (let i = 0; i < 3; i++) {
		await page.mouse.wheel(0, 2000);
		await page.waitForTimeout(400);
	}
	const at = await page.evaluate(() => scrollY);
	const open = () => page.evaluate(() => {
		const a = [...document.querySelectorAll<HTMLElement>('main [data-pin] a')].find((e) => e.getBoundingClientRect().top > 100)!;
		a.click();
		return a.closest<HTMLElement>('[data-pin]')!.dataset.pin!;
	});
	const first = await open();
	for (let i = 0; i < 10; i++) {
		await page.waitForTimeout(300);
		await settled(page);
		if (i < 9) {
			await tile.first().waitFor();
			await open();
		}
	}
	for (let i = 0; i < 10; i++) {
		await nativeBack(page);
		await page.waitForTimeout(300);
		await settled(page);
	}
	await page.waitForURL('**/search/results?q=cups');
	expect(await page.evaluate(() => scrollY)).toBe(at);
	expect(await page.locator(`main [data-pin="${first}"]`).count()).toBe(1);
	await close();
});

test('from pin to pin and back: the same place in the list, without asking again', async () => {
	const { page, problems, close } = await openFromTile(app, rawPin(1));
	await page.locator('li').first().waitFor();
	await page.evaluate(() => scrollTo(0, 700));
	await page.waitForTimeout(200);
	const before = await page.evaluate(() => ({ y: scrollY, asked: window.__pinfold.router.requests.length }));
	const tile = page.locator('li .cover').nth(3);
	const id = await tile.evaluate((a) => a.closest<HTMLElement>('[data-pin]')!.dataset.pin!);
	await tile.evaluate((a) => (a as HTMLElement).click());
	await page.waitForURL(`**/pin/${id}`);
	await settled(page);
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
	await page.locator('li').first().waitFor();
	const asked = await page.evaluate(() => window.__pinfold.router.requests.length);
	await page.getByRole('button', { name: 'Go back' }).click();
	await page.waitForURL(`**/pin/${idOf(1)}`);
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(before.y);
	expect(await page.evaluate(() => window.__pinfold.router.requests.length)).toBe(asked);
	expect(problems).toEqual([]);
	await close();
});

test('a picture grows from its tile and goes back to it; a quick Back is not lost; less motion means none', async () => {
	const { page, problems, close } = await openFromTile(app, rawPin(1));
	const moves = () => page.evaluate(() => (window as unknown as { moves: number[] }).moves.splice(0));
	await page.evaluate(() => {
		const all: number[] = ((window as unknown as { moves: number[] }).moves = []);
		const start = document.startViewTransition.bind(document);
		document.startViewTransition = ((change: () => Promise<void>) => {
			const named = () => [...document.querySelectorAll<HTMLElement>('[style*=view-transition-name]')].filter((e) => e.style.viewTransitionName === 'hero').length;
			all.push(named());
			return start(async () => {
				await change();
				all.push(named());
			});
		}) as typeof document.startViewTransition;
	});
	const tile = page.locator('li .cover').nth(2);
	await page.locator('li img.shown').first().waitFor({ state: 'attached' });
	await tile.evaluate((a) => (a as HTMLElement).click());
	await settled(page);
	expect(await moves()).toEqual([1, 1]);
	expect(await page.locator('[style*=view-transition-name]').count()).toBe(0);
	await page.getByRole('button', { name: 'Go back' }).click();
	await page.waitForURL(`**/pin/${idOf(1)}`);
	await settled(page);
	expect(await moves()).toEqual([1, 1]);

	// Back in the moment between the new address and the new screen.
	await tile.evaluate(async (a) => {
		(a as HTMLElement).click();
		while (!location.pathname.endsWith((a as HTMLAnchorElement).getAttribute('href')!)) await new Promise((r) => setTimeout(r));
		history.back();
	});
	await page.waitForURL(`**/pin/${idOf(1)}`);
	await settled(page);
	await page.getByRole('heading', { level: 1, name: 'Tulips in a stoneware jug' }).waitFor();

	await moves();
	await page.evaluate(() => (document.documentElement.dataset.motion = 'reduced'));
	await tile.evaluate((a) => (a as HTMLElement).click());
	await expect.poll(() => page.url()).not.toContain(idOf(1));
	expect(await moves()).toEqual([]);
	expect(problems).toEqual([]);
	await close();
});

test('the way back stays on the screen while the pictures below are looked through', async () => {
	const { page, close } = await openFromTile(app, rawPin(1));
	await page.locator('li').first().waitFor();
	await page.evaluate(() => scrollTo(0, 900));
	const box = (await page.getByRole('button', { name: 'Go back' }).boundingBox())!;
	expect(box.y).toBeGreaterThanOrEqual(0);
	expect(box.y).toBeLessThan(20);
	await close();
});

test('opening the same place anew starts at the top', async () => {
	const { page, close } = await openFromTile(app, rawPin(1));
	await page.locator('li').first().waitFor();
	await page.evaluate(() => scrollTo(0, 700));
	await page.waitForTimeout(200);
	await page.goBack();
	await page.waitForURL(`**/pin/${START}`);
	await page.locator(`[data-pin="${idOf(1)}"] .cover`).evaluate((a) => (a as HTMLElement).click());
	await page.waitForURL(`**/pin/${idOf(1)}`);
	await page.locator('li').first().waitFor();
	await page.waitForTimeout(150);
	expect(await page.evaluate(() => scrollY)).toBe(0);
	await close();
});

test('turning the phone and back leaves the picture as it was', async () => {
	const { page, close } = await openFromTile(app, rawPin(1));
	const look = async () => {
		const { width, height } = (await page.locator('.stage').boundingBox())!;
		const picture = (await page.locator('.stage .picture').first().boundingBox())!;
		return [width, height, Math.round(picture.width), Math.round(picture.height)];
	};
	await page.locator('.stage').waitFor();
	const before = await look();
	expect(before[0]).toBe(360);
	await page.setViewportSize({ width: 780, height: 360 });
	await expect.poll(async () => (await look())[0]).toBe(780);
	await expect.poll(async () => (await look())[1]).toBeLessThan(360);
	await page.setViewportSize({ width: 360, height: 780 });
	await expect.poll(look).toEqual(before);
	await close();
});

test('several pictures: swipe or buttons, and the viewer goes on at the same one', async () => {
	const { page, context, problems, close } = await openFromTile(app, rawPin(1, { carousel_data: slides(1, 3, 5) }));
	const stage = page.locator('.stage');
	await stage.getByText('1 of 3').waitFor();
	expect(await page.getByRole('button', { name: 'Previous picture' }).isDisabled()).toBe(true);
	const cdp = await context.newCDPSession(page);
	await touch(cdp, line([300, 200], [40, 205]));
	await stage.getByText('2 of 3').waitFor();
	await page.waitForTimeout(500);
	await page.getByRole('button', { name: 'Open picture full screen' }).nth(1).click();
	const viewer = page.getByRole('dialog', { name: 'Picture, full screen' });
	await viewer.getByText('2 of 3').waitFor();
	await settled(page);
	await touch(cdp, line([300, 400], [40, 405]));
	await viewer.getByText('3 of 3').waitFor();
	await viewer.getByRole('button', { name: 'Download picture' }).click();
	const urls = await page.evaluate(() => (window.__pinfold.device.calls.at(-1)?.args as { urls: string[] }).urls);
	expect(urls.every((u) => u.includes('sample5'))).toBe(true);
	await page.keyboard.press('Escape');
	await viewer.waitFor({ state: 'detached' });
	await stage.getByText('3 of 3').waitFor();
	expect(problems).toEqual([]);
	await close();
});

test('quick taps on Next all count, and Download right after one gets the new picture, on the page and in the viewer', async () => {
	const { page, problems, close } = await openFromTile(app, rawPin(1, { carousel_data: slides(1, 2, 3, 4, 5, 6) }));
	/** In the page, so that the time between the taps is what it says. */
	const taps = (within: string, names: string[], gap: number) =>
		page.evaluate(async ([within, names, gap]) => {
			for (const name of names) {
				const all = [...document.querySelectorAll<HTMLElement>(`${within} button`)];
				all.find((b) => (b.getAttribute('aria-label') ?? b.textContent)?.trim() === name)!.click();
				await new Promise((r) => setTimeout(r, gap));
			}
		}, [within, names, gap] as const);
	const downloaded = () =>
		page.evaluate(() => window.__pinfold.device.calls.filter((c) => c.method === 'saveMedia').map((c) => /sample\d+/.exec((c.args as { urls: string[] }).urls[0])?.[0]));
	const stage = page.locator('.stage');
	await stage.getByText('1 of 6').waitFor();
	await taps('main', ['Next picture', 'Next picture', 'Next picture'], 70);
	await page.waitForTimeout(1200);
	expect(await stage.getByRole('status').textContent()).toBe('4 of 6');
	await taps('main', ['Previous picture', 'Download picture'], 50);
	await expect.poll(downloaded).toEqual(['sample3']);
	await page.waitForTimeout(1200);
	expect(await stage.getByRole('status').textContent()).toBe('3 of 6');

	await page.getByRole('button', { name: 'Open picture full screen' }).nth(2).click();
	const viewer = page.getByRole('dialog', { name: 'Picture, full screen' });
	await viewer.getByText('3 of 6').waitFor();
	await settled(page);
	await taps('.viewer', ['Next picture', 'Next picture'], 70);
	await viewer.getByText('5 of 6').waitFor();
	await page.waitForTimeout(400);
	await taps('.viewer', ['Previous picture', 'Download picture'], 50);
	await expect.poll(downloaded).toEqual(['sample3', 'sample4']);
	await viewer.getByText('4 of 6').waitFor();
	await taps('.viewer', ['Next picture', 'Close'], 50);
	await viewer.waitFor({ state: 'detached' });
	await stage.getByText('5 of 6').waitFor();
	expect(problems).toEqual([]);
	await close();
});

test('viewer: pinch, pan, two taps, one tap for the buttons, pulling down closes', async () => {
	const { page, context, problems, close } = await openFromTile(app, rawPin(1));
	const cdp = await context.newCDPSession(page);
	const open = () => page.getByRole('button', { name: 'Open picture full screen' }).click();
	const viewer = page.getByRole('dialog', { name: 'Picture, full screen' });
	await open();
	await viewer.locator('img.shown').first().waitFor({ state: 'attached' });
	expect(await page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('dialog');
	await settled(page);
	const ground = () => page.evaluate(() => window.__pinfold.device.calls.filter((c) => c.method === 'setGround').at(-1)?.args);
	expect(await ground()).toEqual({ black: true });

	// The picture lies in the middle of the screen.
	const box = (await viewer.locator('[data-here] > .picture').boundingBox())!;
	expect([Math.round(box.x), Math.round(box.y)]).toEqual([0, Math.round((780 - box.height) / 2)]);

	await touch(cdp, Array.from({ length: 9 }, (_, i): P[] => [[180 - 20 - i * 5, 390], [180 + 20 + i * 5, 390]]));
	await expect.poll(() => zoomOf(page)).toEqual({ s: 3, x: 0, y: 0 });
	await touch(cdp, line([100, 390], [160, 420]), 40);
	const panned = await zoomOf(page);
	expect(panned.x).toBeGreaterThan(30);
	await page.waitForTimeout(400);
	for (let i = 0; i < 2; i++) await page.touchscreen.tap(180, 390);
	await expect.poll(() => zoomOf(page)).toEqual({ s: 1, x: 0, y: 0 });
	await page.waitForTimeout(350);
	for (let i = 0; i < 2; i++) await page.touchscreen.tap(180, 390);
	await expect.poll(async () => (await zoomOf(page)).s).toBe(2.5);
	await page.waitForTimeout(350);
	for (let i = 0; i < 2; i++) await page.touchscreen.tap(180, 390);
	await expect.poll(async () => (await zoomOf(page)).s).toBe(1);

	const off = () => viewer.locator('.controls').evaluate((c) => c.classList.contains('off'));
	await expect.poll(off, { timeout: 4000 }).toBe(true);
	await page.waitForTimeout(350);
	await page.touchscreen.tap(180, 390);
	await expect.poll(off).toBe(false);
	await page.waitForTimeout(350);
	await touch(cdp, line([180, 300], [185, 600]));
	await viewer.waitFor({ state: 'detached' });
	expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Open picture full screen');
	expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('');
	expect(await ground()).toEqual({ black: false });
	expect(problems).toEqual([]);
	await close();
});

test('viewer: when the original fails the smaller picture stays and a note says so; a sheet opens above it', async () => {
	const { page, close } = await openFromTile(app, rawPin(1));
	await page.route(/1500x/, (r) => r.fulfill({ status: 404, body: '' }));
	await page.getByRole('button', { name: 'Open picture full screen' }).click();
	const viewer = page.getByRole('dialog', { name: 'Picture, full screen' });
	await viewer.getByText("The original didn't load. This is a smaller copy.").waitFor({ timeout: 8000 });
	expect(await viewer.locator('img.shown').count()).toBeGreaterThan(0);
	await viewer.getByRole('button', { name: 'Save', exact: true }).evaluate((b) => (b as HTMLElement).focus());
	await page.keyboard.press('Enter');
	await viewer.getByRole('button', { name: 'Saved. Add to collection' }).click();
	const sheet = page.getByRole('dialog', { name: 'New collection' });
	await sheet.waitFor();
	await page.waitForTimeout(300);
	expect(await sheet.evaluate((s) => {
		const r = s.querySelector('h2')!.getBoundingClientRect();
		return s.contains(document.elementFromPoint(r.x + 5, r.y + 5));
	})).toBe(true);
	await close();
});

/** Whether the message covers the title, and whether it covers the buttons above it. */
const covered = async (page: Page) => {
	await page.locator('.toast').waitFor();
	await page.waitForTimeout(250);
	return page.evaluate(() => {
		const at = (s: string) => document.querySelector(s)!.getBoundingClientRect();
		const message = at('.toast');
		return ['main .title', 'main .act'].filter((s) => at(s).top < message.bottom && at(s).bottom > message.top);
	});
};

test.each([[1, 1], [1.5, 1], [2, 1], [1.5, 0], [2, 0]])('at %s x text no message covers the title', async (textScale, tall) => {
	// The second kind of picture is much wider than high, so that there is little room above the buttons.
	const wide = { images: { '736x': { url: 'https://i.pinimg.com/736x/aa/bb/cc/sample1.jpg', width: 736, height: 368 } } };
	const { page, problems, close } = await openFromTile(app, rawPin(1, tall ? {} : wide), {}, { textScale });
	const act = page.locator('main .act .folding button');
	const found: string[] = [];
	const look = async (when: string) => found.push(...(await covered(page)).filter((s) => tall || s.includes('title')).map((s) => `${when}: ${s}`));
	await act.click();
	await look('saved');
	await act.click();
	await page.getByLabel('Name of the collection').fill('Ideas for the kitchen');
	await page.getByRole('button', { name: 'Create and add' }).click();
	await look('added');
	await act.click();
	await page.getByRole('button', { name: /^Unsave/ }).click();
	await look('unsaved');
	await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
	await page.locator('.toast').getByText('Put back').waitFor();
	await look('put back');
	await page.evaluate(() => (window.__pinfold.device.failWith = 'OFFLINE'));
	await page.getByRole('button', { name: 'Download picture' }).click();
	await page.locator('.toast').getByText('Not downloaded.').waitFor();
	await look('not downloaded');
	expect(found).toEqual([]);
	expect(problems).toEqual([]);
	await close();
});

test('the bar at the top says which picture this is, saves it, and leads back up', async () => {
	const { page, problems, close } = await openFromTile(app, rawPin(1));
	const save = page.locator('.top').getByRole('button', { name: 'Save', exact: true });
	expect(await save.count()).toBe(0);
	await page.evaluate(() => scrollTo(0, 800));
	await save.click();
	await page.locator('.toast').getByText('Saved to your Library').waitFor();
	await page.locator('.top').getByRole('button', { name: 'Saved. Add to collection' }).waitFor();
	await page.getByRole('button', { name: 'Scroll up to Tulips in a stoneware jug' }).click();
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
	await expect.poll(() => save.count()).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

test('hiding a picture on its page goes back to the list, without the picture and with Undo', async () => {
	const tile = rawPin(1);
	const { page, problems, close } = await openFromTile(app, tile);
	await page.getByRole('button', { name: 'More actions' }).click();
	await page.getByRole('button', { name: 'Hide this picture' }).click();
	await page.waitForURL(`**/pin/${START}`);
	await page.locator('.toast').getByText('Picture hidden').waitFor();
	const inList = page.locator(`[data-pin="${tile.id as string}"]`);
	await expect.poll(() => inList.count()).toBe(0);
	await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
	await inList.waitFor();
	expect(problems).toEqual([]);
	await close();
});

test('Back while a picture is being hidden goes back one screen, not two', async () => {
	const tile = rawPin(1);
	const { page, problems, close } = await openFromTile(app, tile);
	await page.getByRole('button', { name: 'More actions' }).click();
	await page.evaluate(() => {
		window.__pinfold.store.writeWaits = new Promise((done) => Object.assign(window, { written: done }));
	});
	await page.getByRole('button', { name: 'Hide this picture' }).click();
	await page.getByRole('dialog').waitFor({ state: 'detached' });
	await nativeBack(page);
	await page.waitForURL(`**/pin/${START}`);
	await page.evaluate(() => (window as unknown as { written(): void }).written());
	await page.locator('.toast').getByText('Picture hidden').waitFor();
	await page.waitForTimeout(400);
	expect(page.url()).toContain(`/pin/${START}`);
	expect(problems).toEqual([]);
	await close();
});

test('hiding a picture that was opened from the library stays on it', async () => {
	const { page, problems, close } = await app.open('/library/all', { seed: seedOf({ pins: 3 }) });
	await page.locator('main li .cover').first().click();
	await page.waitForURL('**/pin/**');
	await settled(page);
	const url = page.url();
	await page.getByRole('button', { name: 'More actions' }).click();
	await page.getByRole('button', { name: 'Hide this picture' }).click();
	await page.locator('.toast').getByText('What you saved stays in your Library').waitFor();
	await page.waitForTimeout(300);
	expect(page.url()).toBe(url);
	await page.getByRole('button', { name: 'More actions' }).click();
	await page.getByRole('button', { name: 'Show this again in lists' }).waitFor();
	expect(problems).toEqual([]);
	await close();
});

test('a pin opened by its address: waits, shows, or tells why not', async () => {
	const { page, problems, close } = await app.open('/welcome');
	await script(page, { pin: 'TIMEOUT', related: [] });
	await follow(page, `/pin/${START}`);
	await page.getByText('This is taking too long.').waitFor();
	await script(page, { pin: rawPin(1), related: [] });
	await page.getByRole('button', { name: 'Try again' }).click();
	await page.getByRole('heading', { name: 'Tulips in a stoneware jug' }).waitFor();
	await page.getByText('Nothing similar found.').waitFor();
	await script(page, { pin: 404 });
	await follow(page, '/pin/700000000009');
	await page.getByText('This picture is no longer on Pinterest.').waitFor();
	expect(problems).toEqual([]);
	await close();
});

test('a picture without words: no empty list of similar ones', async () => {
	const bare = rawPin(1, { title: '', auto_alt_text: '', board: null, pin_join: null });
	const { page, problems, close } = await openFromTile(app, bare, {});
	await expect.poll(() => stageShows(page)).toBe(true);
	expect(await page.getByText(/More like this|Nothing similar/).count()).toBe(0);
	expect(problems).toEqual([]);
	await close();
});

const SHOW_AI = { store: [{ ns: 'setting' as const, k: 'hideAi', v: 'false' }] };
const KINDS: Record<string, Record<string, unknown>> = {
	plain: rawPin(1, { digital_media_source_type: 16, description: 'A quiet corner for the first flowers of the year. '.repeat(8) }),
	slides: rawPin(1, { carousel_data: slides(1, 3, 5) }),
	video: rawPin(3, { videos: video }),
	gif: rawPin(2, { embed: { type: 'gif', src: 'https://i.pinimg.com/236x/aa/bb/cc/sample2.gif', width: 236, height: 236 } })
};

test.each(['light', 'dark', 'black'].flatMap((theme) => [1, 2].map((textScale) => ({ theme, textScale }))))(
	'$theme at $textScale x text: axe, control sizes, nothing wider than the screen',
	async ({ theme, textScale }) => {
		const found: string[] = [];
		const check = async (page: Page, name: string) => {
			const bad = await page.evaluate(async () => {
				const axe = (window as unknown as { axe: { run(o: object): Promise<{ violations: { id: string; impact: string; nodes: { html: string }[] }[] }> } }).axe;
				const out = (await axe.run({ resultTypes: ['violations'] })).violations
					.filter((v) => ['serious', 'critical'].includes(v.impact))
					.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 160)).join(' | ')}`);
				for (const el of document.querySelectorAll('button, a')) {
					const { width, height } = el.getBoundingClientRect();
					if (el.closest('[inert]') || width === 0) continue;
					if (width < 47.5 || height < 47.5) out.push(`small ${Math.round(width)}x${Math.round(height)}: ${el.outerHTML.slice(0, 120)}`);
				}
				if (document.documentElement.scrollWidth > innerWidth) out.push(`page is ${document.documentElement.scrollWidth} wide`);
				return out;
			});
			found.push(...bad.map((b) => `${name}: ${b}`));
		};
		await Promise.all(
			Object.entries(KINDS).map(async ([name, tile]) => {
				const { page, problems, close } = await openFromTile(app, tile, {}, { theme, textScale, seed: SHOW_AI });
				await page.waitForTimeout(300);
				await page.evaluate(AXE);
				await check(page, name);
				if (name === 'slides' || name === 'plain') {
					await page.getByRole('button', { name: 'More actions' }).click();
					await page.waitForTimeout(300);
					await check(page, `${name} menu`);
					await page.keyboard.press('Escape');
					await page.getByRole('dialog').waitFor({ state: 'detached' });
					await page.getByRole('button', { name: 'Open picture full screen' }).first().click();
					await page.waitForTimeout(300);
					await check(page, `${name} viewer`);
				}
				found.push(...problems);
				await close();
			})
		);
		expect(found).toEqual([]);
	}
);
