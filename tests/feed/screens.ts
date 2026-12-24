import type { Page } from 'playwright-core';
import type { Follow, Settings } from '../../src/lib/data/model.ts';
import type { Pin } from '../../src/lib/api/types.ts';
import type { FakeSeed } from '../../src/lib/native/fake/control.ts';
import type { Op } from '../../src/lib/native/store.ts';
import { settled } from '../harness/browser.ts';

const RATIOS = [1.5, 1.25, 1, 1.78, 1.4, 1.2, 0.75, 1.5, 1.33, 2.6, 1.1, 0.5];
const COLORS = ['#d9d3b8', '#f0d9c4', '#efe6d8', '#cfdde2', '#f3ebc4', '#d8cfe3', '#d4e2dc', '#eccfc9'];
const TITLES = ['Hills after rain', 'Tulips in a stoneware jug', 'Cup from above', 'Three towers', 'Yellow tulips', 'Evening ridge', 'Green cup', 'Red roofs'];

/** The address and shape that tests/ui/art.ts draws for number n. */
const sample = (n: number, w: number) => ({
	url: `https://i.pinimg.com/${w}x/aa/bb/cc/sample${n}.jpg`,
	w,
	h: Math.round(w * RATIOS[(n * 5 + Math.floor(n / 12)) % RATIOS.length])
});

export const drawnPin = (n: number): Pin => ({
	id: String(700_000 + n), title: TITLES[n % 8], description: '', alt: `${TITLES[n % 8]}, number ${n}`,
	image: { sizes: [236, 474, 736].map((w) => sample(n, w)), original: null },
	slides: [], gif: null,
	video: n % 11 === 3 ? { url: 'https://v1.pinimg.com/a.mp4', type: 'mp4', durationMs: 17_000, w: 720, h: 1280 } : null,
	color: COLORS[n % 8], link: null, board: null, author: { username: 'alder', name: 'Studio Alder', avatar: null },
	createdAt: null, aiMarked: false, shopping: false, tags: []
});

/** The same pin the way Pinterest sends it. */
export const rawPin = (n: number, change: object = {}) => {
	const p = drawnPin(n);
	const images = Object.fromEntries(p.image.sizes.map((s) => [`${s.w}x`, { url: s.url, width: s.w, height: s.h }]));
	return { type: 'pin', id: p.id, title: p.title, alt_text: p.alt, images, dominant_color: p.color, ...change };
};
const rawBoard = (n: number) => ({
	type: 'board', id: String(900 + n), url: `/alder/board-${n}/`, pin_count: n * 37 + 1,
	name: ['Spring table', 'Glazes to try', 'Stoneware', 'Small studio', 'Kiln notes', 'A very long board name about ceramics'][n % 6],
	image_cover_hd_url: sample(n, 474).url, owner: { username: 'alder', full_name: 'Studio Alder' }
});
const rawPerson = (n: number) => ({
	type: 'user', id: String(100 + n), username: `person${n}`, follower_count: n * 1234,
	full_name: ['Studio Alder', 'Birch', 'Mara Lind', 'Clay Club'][n % 4]
});

/** Answers searches with drawn pins, boards and people. Works from the next request on. */
export async function drawnAnswers(page: Page, more = true): Promise<void> {
	const results = Object.fromEntries(
		Object.entries({ pins: rawPin, videos: rawPin, boards: rawBoard, users: rawPerson }).map(([scope, make]) => [
			scope,
			[0, 1, 2, 3].map((p) => Array.from({ length: 20 }, (_, i) => make(p * 20 + i)))
		])
	);
	await page.evaluate(({ results, more }) => {
		window.__pinfold.router.handler = ({ url }) => {
			if (!url.pathname.includes('BaseSearchResource')) return null;
			const { scope, bookmarks } = JSON.parse(url.searchParams.get('data')!).options;
			const n = Number(bookmarks[0] || 0);
			const response = { status: 'success', data: { results: results[scope][n] }, bookmark: more && n < 3 ? String(n + 1) : '-end-' };
			return { status: 200, body: JSON.stringify({ resource_response: response }) };
		};
	}, { results, more });
}

export const topic = (name: string): Follow => ({ kind: 'topic', key: `topic:${name}`, topic: { id: null, name }, addedAt: 1 });

export function seed(o: {
	settings?: Partial<Settings>; follows?: Follow[]; recent?: string[]; pins?: Pin[]; age?: number; saved?: Pin[]; route?: FakeSeed['route'];
} = {}): FakeSeed {
	const entry = (ns: Op['ns'], k: string, value: unknown, order: number): Op => ({ ns, k, v: JSON.stringify({ order, value }) });
	const store: Op[] = [
		...Object.entries({ onboarded: true, ...o.settings }).map(([k, v]): Op => ({ ns: 'setting', k, v: JSON.stringify(v) })),
		...(o.follows ?? []).map((f, i) => entry('follow', f.key, f, 100 - i)),
		...(o.recent ?? []).map((q, i) => entry('recent', q, q, 100 - i)),
		...(o.saved ?? []).map((p, i) => entry('pin', p.id, p, 100 - i))
	];
	if (o.pins) {
		const sourceKeys = o.follows?.map((f) => f.key) ?? ['explore'];
		store.push(
			{ ns: 'feed', k: 'head', v: JSON.stringify({ sourceKeys, at: Date.now() - (o.age ?? 1000), parts: 1 }) },
			{ ns: 'feed', k: 'pins:00', v: JSON.stringify(o.pins) }
		);
	}
	return { store, route: o.route };
}

/** Goes to another screen without starting the app again. */
export async function visit(page: Page, path: string): Promise<void> {
	// Before the first screen is there, the click would load the page again.
	await page.locator('main h1, header h1').first().waitFor({ state: 'attached' });
	await page.evaluate((path) => {
		const a = Object.assign(document.createElement('a'), { href: path });
		document.body.append(a);
		a.click();
		a.remove();
	}, path);
	await page.waitForURL((u) => u.pathname + u.search === path);
	await settled(page);
}
