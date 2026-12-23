import type { Page } from 'playwright-core';

type Json = Record<string, unknown>;

const RATIOS = [1.5, 1.25, 1, 1.78, 1.4, 1.2, 0.75, 1.5, 1.33, 2.6, 1.1, 0.5];
const COLOURS = ['#d9d3b8', '#f0d9c4', '#efe6d8', '#cfdde2', '#f3ebc4', '#d8cfe3', '#d4e2dc', '#eccfc9'];
const address = (size: number, n: number) => `https://i.pinimg.com/${size}x/aa/bb/cc/sample${n}.jpg`;

export const OWNER = 'studio_alder';
export const NAMES = [
	'Spring table', 'Film posters', 'Small kitchens', 'Balcony', 'Stoneware', 'Linen and wool', 'Paths through a garden',
	'Letters', 'Lamps', 'Bread', 'Shelves', 'Winter'
];

function pin(n: number): Json {
	const ratio = RATIOS[(n * 5 + Math.floor(n / 12)) % RATIOS.length];
	return {
		type: 'pin',
		id: String(1000 + n),
		title: `Picture ${n}`,
		auto_alt_text: `a drawing, number ${n}`,
		dominant_color: COLOURS[n % 8],
		images: Object.fromEntries(
			[236, 474, 736].map((w) => [`${w}x`, { url: address(w, n), width: w, height: Math.round(w * ratio) }])
		),
		pinner: { username: OWNER, full_name: 'Studio Alder' }
	};
}

const board = (n: number, more: Json = {}): Json => ({
	type: 'board',
	id: String(500 + n),
	name: NAMES[n % NAMES.length] + (n < NAMES.length ? '' : ` ${n}`),
	url: `/${OWNER}/board-${n}/`,
	description: '',
	pin_count: n * 37 + 1,
	section_count: 0,
	image_cover_hd_url: address(474, n),
	owner: { username: OWNER, full_name: 'Studio Alder', image_medium_url: address(280, 1) },
	...more
});

const ok = (data: unknown, bookmark = '-end-') => ({
	status: 200,
	body: JSON.stringify({ resource_response: { status: 'success', data, bookmark } })
});

const page = (make: (n: number) => Json, number: number, pages: number, size: number, from = 0) =>
	ok(Array.from({ length: size }, (_, i) => make(from + (number - 1) * size + i)), number < pages ? `p${number + 1}` : undefined);

export const BOARD_PAGES = 5;

/** Answers in the shape of Pinterest's own, by "Resource", "Resource slug" or "Resource bookmark". */
export function answers() {
	const all: Record<string, { status: number; body: string }> = {
		UserResource: ok({
			type: 'user', username: OWNER, full_name: 'Studio Alder', image_xlarge_url: address(280, 1),
			about: 'Pots, jugs and the tables they stand on. Made slowly in a small workshop by the harbour, and photographed in the morning when the light is good.',
			follower_count: 1_034_271, pin_count: 4820, board_count: 14
		}),
		'BoardResource board-0': ok(board(0, {
			description: 'Jugs, tulips and plain linen. Things for a long lunch in April, when the doors can stay open for the first time in the year.',
			section_count: 4,
			pin_count: 214
		})),
		BoardSectionsResource: ok(
			['Tulips', 'Jugs', 'Linen', 'Candles and light'].map((title, i) => ({ type: 'board_section', id: String(90 + i), title, pin_count: 9 }))
		),
		BoardSectionPinsResource: page(pin, 1, 1, 9, 300)
	};
	for (let n = 1; n < 24; n++) all[`BoardResource board-${n}`] = ok(board(n));
	for (let n = 1; n <= 2; n++) all[`BoardsFeedResource p${n}`] = page(board, n, 2, 12);
	for (let n = 1; n <= BOARD_PAGES; n++) all[`BoardFeedResource p${n}`] = page(pin, n, BOARD_PAGES, 25);
	for (let n = 1; n <= 3; n++) all[`UserPinsResource p${n}`] = page(pin, n, 3, 25, 200);
	return all;
}

/**
 * Makes the fake router answer with `answers()`. `window.__fail` maps a resource to a router code or a reply
 * and is looked at for each request.
 */
export async function steer(p: Page): Promise<void> {
	await p.evaluate((all) => {
		const w = window as unknown as { __fail: Record<string, unknown> };
		w.__fail ??= {};
		window.__pinfold.router.handler = ({ url }) => {
			const resource = url.pathname.split('/')[2];
			if (resource in w.__fail) return w.__fail[resource] as never;
			const { options } = JSON.parse(url.searchParams.get('data') ?? '{}') as { options: { bookmarks?: string[]; slug?: string } };
			return all[resource] ?? all[`${resource} ${options.slug ?? (options.bookmarks?.[0] || 'p1')}`] ?? null;
		};
	}, answers());
}

/** Follows a link inside the app, so that the steered fakes stay. */
export async function enter(p: Page, path: string): Promise<void> {
	await p.evaluate((href) => {
		const a = document.createElement('a');
		a.href = href;
		a.textContent = 'go';
		document.querySelector('main')!.append(a);
		a.click();
		a.remove();
	}, path);
	await p.waitForURL(`**${path}`);
}
