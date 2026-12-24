import type { Page } from 'playwright-core';
import type { RouterCode } from '../../src/lib/native/router.ts';
import { settled, type Harness, type OpenOptions } from '../harness/browser.ts';
import { drawnPictures } from '../ui/art.ts';

const RATIOS = [1.5, 1.25, 1, 1.78, 1.4, 1.2, 0.75, 1.5, 1.33, 2.6, 1.1, 0.5];
const COLORS = ['#D9D3B8', '#F0D9C4', '#EFE6D8', '#CFDDE2', '#F3EBC4', '#D8CFE3', '#D4E2DC', '#ECCFC9'];
const TITLES = ['Hills after rain', 'Tulips in a stoneware jug', 'Cup from above', 'Three towers', 'Yellow tulips', 'Evening ridge', 'Green cup', 'Red roofs'];

/** Drawing n of tests/ui/art.ts, as Pinterest describes pictures. */
export function images(n: number): Record<string, { url: string; width: number; height: number }> {
	const ratio = RATIOS[(n * 5 + Math.floor(n / 12)) % RATIOS.length];
	const one = (w: number) => ({ url: `https://i.pinimg.com/${w}x/aa/bb/cc/sample${n}.jpg`, width: w, height: Math.round(w * ratio) });
	return { '236x': one(236), '474x': one(474), '736x': one(736), orig: one(1500) };
}

/** An opaque id, as nearly all lists have them. */
export const idOf = (n: number) => `e1_sample_pin_${String(n).padStart(4, '0')}`;

export function rawPin(n: number, change: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		type: 'pin',
		id: idOf(n),
		title: TITLES[n % TITLES.length],
		description: '',
		auto_alt_text: `drawing of ${TITLES[n % TITLES.length].toLowerCase()}`,
		dominant_color: COLORS[n % COLORS.length],
		images: images(n),
		link: 'https://www.example.com/tulips?id=7&utm_source=pin',
		board: { id: '77', name: 'Spring table', url: '/alder/spring-table/' },
		pinner: { username: 'alder', full_name: 'Studio Alder' },
		pin_join: { visual_annotation: ['tulips', 'stoneware'] },
		...change
	};
}

export const slides = (...ns: number[]) => ({ cover_index: 0, carousel_slots: ns.map((n) => ({ images: images(n) })) });
export const video = { video_list: { V_720P: { url: 'https://v1.pinimg.com/videos/a/720p/clip.mp4', width: 720, height: 1280, duration: 17_000 } } };

export interface Script {
	/** Answer of PinResource: a pin, a status, or a failure of the route. */
	pin?: Record<string, unknown> | number | RouterCode;
	related?: Record<string, unknown>[] | number | RouterCode;
	/** Pictures that answer 404 from now on. */
	broken?: RegExp;
	/** How long every answer takes. */
	delayMs?: number;
}

/** Decides what the fake Pinterest says about pins from now on. */
export async function script(page: Page, { pin, related, delayMs = 0 }: Script): Promise<void> {
	await page.evaluate(
		({ pin, related, delayMs }) => {
			window.__pinfold.router.delayMs = delayMs;
			const say = (data: unknown): ReturnType<NonNullable<typeof window.__pinfold.router.handler>> => {
				if (typeof data === 'string') return data as never;
				if (typeof data === 'number') return { status: data, contentType: 'application/json', body: '{"resource_response":{"status":"failure","code":1}}' };
				return {
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({ resource_response: { status: 'success', code: 0, data, bookmark: '-end-' } })
				};
			};
			window.__pinfold.router.handler = ({ url }) => {
				const options = () => JSON.parse(url.searchParams.get('data') ?? '{}').options as { id?: string };
				if (url.pathname.includes('/PinResource/') && pin !== undefined) {
					return say(typeof pin === 'object' ? { ...pin, id: options().id } : pin);
				}
				if (url.pathname.includes('/RelatedPinFeedResource/') && related !== undefined) return say(related);
				if (url.pathname.includes('/BaseSearchResource/') && related !== undefined) {
					return say(Array.isArray(related) ? { results: related } : related);
				}
				return null;
			};
		},
		{ pin, related, delayMs }
	);
}

/** Follows a link inside the app, as another screen would. */
export async function follow(page: Page, path: string): Promise<void> {
	// Before the app has started, a click would load the page again.
	await page.locator('h1').first().waitFor({ state: 'attached' });
	await page.waitForTimeout(100);
	await page.evaluate((path) => {
		const a = document.createElement('a');
		a.href = path;
		document.body.append(a);
		a.click();
		a.remove();
	}, path);
}

export const START = '700000000001';

/** Opens a pin by address, then the first tile below it, so that the second pin comes from its tile. */
export async function openFromTile(app: Harness, tile: Record<string, unknown>, then: Script = {}, options?: OpenOptions & { theme?: string }) {
	const opened = await app.open('/welcome', options);
	const { page } = opened;
	if (options?.theme) await page.evaluate((t) => (document.documentElement.dataset.theme = t), options.theme);
	await drawnPictures(page);
	await script(page, { pin: rawPin(90), related: [tile, ...[2, 5, 7, 4, 6].map((n) => rawPin(n))] });
	await follow(page, `/pin/${START}`);
	const first = page.locator(`[data-pin="${tile.id as string}"]`);
	await first.locator('img.shown').waitFor({ state: 'attached', timeout: 8000 });
	await script(page, { related: [5, 4, 2, 7, 6, 8, 10, 11].map((n) => rawPin(n)), ...then });
	if (then.broken) await page.route(then.broken, (r) => r.fulfill({ status: 404, body: '' }));
	await first.locator('.cover').evaluate((a) => (a as HTMLElement).click());
	await page.waitForURL(`**/pin/${tile.id as string}`);
	await settled(page);
	return opened;
}
