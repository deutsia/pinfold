import { expect, onTestFinished, test, vi } from 'vitest';
import type { Pin } from '../../src/lib/api/index.ts';
import type { Op } from '../../src/lib/native/index.ts';
import type { CannedReply, FakeSeed } from '../../src/lib/native/fake/index.ts';
import type { Follow } from '../../src/lib/data/model.ts';
import { pin, started } from '../data/helpers.ts';

const HOUR = 3_600_000;
const topic = (name: string): Follow => ({ kind: 'topic', key: `topic:${name}`, topic: { id: null, name }, addedAt: 1 });
const board = (id: string | null, slug = 'cats'): Follow => ({
	kind: 'board', key: `board:ann/${slug}`, board: { id, name: 'Cats', username: 'ann', slug }, addedAt: 1
});
const put = (list: Follow[]): Op[] =>
	list.map((f, i) => ({ ns: 'follow', k: f.key, v: JSON.stringify({ order: 100 - i, value: f }) }));
const cached = (pins: Pin[], sourceKeys: string[], age: number): Op[] => [
	{ ns: 'feed', k: 'head', v: JSON.stringify({ sourceKeys, at: Date.now() - age, parts: 1 }) },
	{ ns: 'feed', k: 'pins:00', v: JSON.stringify(pins) }
];

async function home(seed: FakeSeed = {}) {
	const app = await started(seed);
	const { feed } = await import('../../src/lib/feed/feed.svelte.ts');
	const requests = () =>
		app.fakes.router.requests.map((r) => {
			const url = new URL(r.url);
			const { options } = JSON.parse(url.searchParams.get('data')!);
			return { resource: url.pathname.split('/')[2], ...options } as { resource: string; query?: string; board_id?: string };
		});
	const queries = () => requests().map((r) => r.query);
	const ids = () => feed.view!.list.items.map((p) => p.id);
	const kept = () => JSON.parse(app.fakes.store.dump().feed.head ?? 'null') as { at: number; sourceKeys: string[] } | null;
	const settled = () => vi.waitFor(() => {
		const { phase, refreshing } = feed.view!.list;
		if (refreshing || phase === 'first' || phase === 'more') throw new Error('busy');
	});
	return { ...app, feed, requests, queries, ids, kept, settled };
}
const failFor = (words: string[], code: 'TIMEOUT' | 'OFFLINE' = 'TIMEOUT') =>
	({ url }: { url: URL }): CannedReply | 'TIMEOUT' | 'OFFLINE' | null =>
		words.includes(JSON.parse(url.searchParams.get('data')!).options.query) ? code : null;

test('a new user gets pictures of three subjects without following anything', async () => {
	const h = await home();
	await h.feed.open();
	expect(h.feed.exploring).toBe(true);
	await h.feed.view!.list.start();
	expect(h.ids().length).toBeGreaterThan(10);
	const { topicSearches, topicsOfDay } = await import('../../src/lib/data/topics.ts');
	expect(h.queries().toSorted()).toEqual(topicsOfDay().flatMap((t) => topicSearches(t.name)).toSorted());
	expect(h.kept()?.sourceKeys[0]).toBe('explore');
});

test('an answer that cannot be read is an error, not an empty Home', async () => {
	const h = await home();
	h.fakes.router.reply = { status: 200, body: '{"resource_response":{"data":{"surprise":1}}}' };
	await h.feed.open();
	await h.feed.view!.list.start();
	expect(h.feed.view!.list).toMatchObject({ phase: 'idle', error: { kind: 'unreadable' } });
	expect(h.kept()).toBeNull();
});

test('a start shows the last pictures at once and gets new ones, coming back to Home does not', async () => {
	const h = await home({ store: [...put([topic('cats')]), ...cached([pin(1), pin(2)], ['topic:cats'], HOUR)] });
	await h.feed.open();
	expect(h.ids()).toEqual(['1001', '1002']);
	expect(h.feed.untouched).toBe(true);
	await vi.waitFor(() => expect(h.feed.newCount).toBeGreaterThan(5));
	expect(h.ids()).toEqual(['1001', '1002']);
	h.feed.showNew();
	expect(h.feed.untouched).toBe(false);
	const n = h.requests().length;
	await h.feed.open();
	expect(h.requests()).toHaveLength(n);
	expect(h.feed.newCount).toBe(0);
});

const bookmarks = (h: { requests: () => object[] }) =>
	(h.requests() as { bookmarks?: string[] }[]).map((r) => r.bookmarks?.[0] ?? '');

test('each refresh of a topic goes on where it was, and the end leads back to the start', async () => {
	const h = await home({ store: put([topic('cats')]) });
	await h.feed.open();
	await h.feed.view!.list.start();
	const first = h.ids();
	await h.feed.refresh();
	expect(bookmarks(h)).toEqual(['', 'fake-2']);
	expect(h.ids().filter((id) => first.includes(id))).toEqual([]);
	await h.feed.view!.list.more();
	await h.feed.refresh();
	expect(bookmarks(h)).toEqual(['', 'fake-2', 'fake-3', 'fake-4']);
});

test('a start goes to the next page by its number, and no bookmark is ever stored', async () => {
	const h = await home({ store: put([topic('cats')]) });
	await h.feed.open();
	await h.feed.view!.list.start();
	await h.feed.view!.list.more();
	await vi.waitFor(() => expect(h.saved().some((o) => o.k === 'pages')).toBe(true));
	const { feed } = h.fakes.store.dump();
	expect(JSON.parse(feed.pages!)).toEqual({ 'topic:cats': 3 });
	expect(JSON.stringify(h.fakes.store.dump())).not.toContain('fake-');

	const next = await home({ store: Object.entries(feed).map(([k, v]) => ({ ns: 'feed' as const, k, v })).concat(put([topic('cats')]) as never) });
	await next.feed.open();
	await vi.waitFor(() => expect(next.feed.newCount).toBeGreaterThan(0));
	expect(bookmarks(next)).toEqual(['', 'fake-2', 'fake-3']);
});

test('with many topics few pages are passed over, and a failure on the way shows what there is', async () => {
	const pages = (n: number): Op => ({ ns: 'feed', k: 'pages', v: JSON.stringify(Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`topic:t${i}`, n]))) });
	const many = Array.from({ length: 8 }, (_, i) => topic(`t${i}`));
	const h = await home({ store: [...put(many), pages(3)] });
	await h.feed.open();
	await h.feed.view!.list.start();
	expect(h.requests()).toHaveLength(8 * 3);

	const one = await home({ store: [...put([topic('cats')]), { ns: 'feed', k: 'pages', v: '{"topic:cats":3}' }] });
	one.fakes.router.handler = ({ url }) => (url.searchParams.get('data')!.includes('fake-3') ? 'TIMEOUT' : null);
	await one.feed.open();
	await one.feed.view!.list.start();
	expect(one.feed.view!.list.error).toBeNull();
	expect(one.ids().length).toBeGreaterThan(0);
	expect(one.feed.failures.size).toBe(0);
});

test('a bookmark that is no longer good leads back to the start', async () => {
	const h = await home({ store: put([topic('cats')]) });
	await h.feed.open();
	await h.feed.view!.list.start();
	h.fakes.router.handler = ({ url }) =>
		url.searchParams.get('data')!.includes('fake-') ? { status: 404, body: '{"resource_response":{"error":{"code":40}}}' } : null;
	await h.feed.refresh();
	expect(h.feed.view!.list.error).toBeNull();
	expect(h.ids().length).toBeGreaterThan(5);
});

/** A topic of its own with so many pages of one picture. */
async function small(pages: number, next = 1) {
	vi.resetModules();
	const { goesOn, nextPages, setPages, setSources } = await import('../../src/lib/feed/places.ts');
	setPages({ small: next });
	const asked: number[] = [];
	const load = goesOn('small', async ({ cursor }) => {
		const n = cursor ? Number(cursor) : 1;
		asked.push(n);
		return { items: [pin(n)], next: n < pages ? String(n + 1) : null };
	});
	const got = (page: { items: Pin[] }) => page.items.map((p) => Number(p.id) - 1000);
	return { load, asked, got, setSources, stored: () => nextPages(['small']).small };
}

test('a list that began further on gets the first pages at its end, and each page once', async () => {
	const { load, asked, got } = await small(6, 4);
	const seen: number[] = [];
	let cursor: string | null = null;
	do {
		const page: Awaited<ReturnType<typeof load>> = await load({ cursor });
		seen.push(...got(page));
		cursor = page.next;
	} while (cursor !== null && seen.length < 20);
	expect(seen).toEqual([4, 5, 6, 1, 2, 3]);
	expect(asked).toEqual([1, 2, 3, 4, 5, 6, 1, 2, 3]);
});

test('no start begins with the same page as the one before, however much is scrolled', async () => {
	for (const topics of [1, 3, 8, 20]) {
		for (let scrolled = 0; scrolled < 9; scrolled++) {
			let next = 1;
			let last = 0;
			for (let start = 0; start < 8; start++) {
				const s = await small(500, next);
				s.setSources(topics);
				let page = await s.load({ cursor: null });
				expect(s.got(page)[0]).not.toBe(last);
				last = s.got(page)[0];
				for (let i = 0; i < scrolled; i++) page = await s.load({ cursor: page.next });
				next = s.stored();
			}
		}
	}
}, 30_000); // 288 fresh starts, about 4 s on a free computer

test('a list that is behind does not take a topic back', async () => {
	const { load, got } = await small(50);
	const all = await load({ cursor: null });
	let tab = await load({ cursor: null });
	for (let i = 0; i < 2; i++) tab = await load({ cursor: tab.next });
	expect(got(tab)).toEqual([4]);
	expect(got(await load({ cursor: all.next }))).toEqual([2]);
	expect(got(await load({ cursor: null }))).toEqual([5]);
});

test('a slow answer does not cost a topic its place', async () => {
	const h = await home({ store: put([topic('cats')]) });
	await h.feed.open();
	await h.feed.view!.list.start();
	const old = h.ids();
	h.fakes.router.failWith = 'TIMEOUT';
	await h.feed.refresh();
	expect(h.ids()).toEqual(old);
	h.fakes.router.failWith = null;
	await h.feed.refresh();
	expect(bookmarks(h)).toEqual(['', 'fake-2', 'fake-2']);
});

test('at a start the old pictures do not load what the new ones bring', async () => {
	const h = await home({ store: [...put([topic('cats')]), ...cached([pin(1)], ['topic:cats'], HOUR), { ns: 'feed', k: 'pages', v: '{"topic:cats":2}' }] });
	h.fakes.router.delayMs = 20;
	await h.feed.open();
	await h.feed.view!.list.more();
	expect(bookmarks(h).slice(0, 3)).toEqual(['', 'fake-2', 'fake-3']);
	expect(h.feed.newCount).toBeGreaterThan(0);
});

test('after 6 hours the old pictures stay and the new ones wait to be asked for', async () => {
	const h = await home({ store: [...put([topic('cats')]), ...cached([pin(1)], ['topic:cats'], 7 * HOUR)] });
	await h.feed.open();
	await vi.waitFor(() => expect(h.feed.newCount).toBeGreaterThan(5));
	expect(h.ids()).toEqual(['1001']);
	const { screen } = h.feed.view!;
	h.feed.showNew();
	expect(h.feed.newCount).toBe(0);
	expect(h.ids()).not.toContain('1001');
	expect(h.feed.view!.screen).not.toBe(screen);
});

test('a refresh that fails completely keeps the pictures, the copy and its age', async () => {
	const h = await home({ store: [...put([topic('cats')]), ...cached([pin(1), pin(2)], ['topic:cats'], HOUR)] });
	await h.feed.open();
	const before = h.saved();
	h.fakes.router.failWith = 'OFFLINE';
	await h.feed.refresh();
	expect(h.ids()).toEqual(['1001', '1002']);
	expect(h.feed.view!.list.error?.kind).toBe('offline');
	expect(h.saved()).toEqual(before);
	// The next visit tries again by itself, and what it finds waits like everything new.
	h.fakes.router.failWith = null;
	await h.feed.open();
	await vi.waitFor(() => expect(h.feed.newCount).toBeGreaterThan(0));
	expect(h.feed.view!.list.error).toBeNull();
	expect(h.ids()).toEqual(['1001', '1002']);
	h.feed.showNew();
	expect(h.ids()).not.toContain('1001');
});

test('a quiet refresh that fails says so and can be repeated', async () => {
	const h = await home({ store: [...put([topic('cats')]), ...cached([pin(1)], ['topic:cats'], 7 * HOUR)] });
	h.fakes.router.failWith = 'ROUTE_DOWN';
	await h.feed.open();
	await vi.waitFor(() => expect(h.feed.quietError?.kind).toBe('route-down'));
	expect(h.ids()).toEqual(['1001']);
	h.fakes.router.failWith = null;
	await h.feed.retryQuietly();
	expect(h.feed.quietError).toBeNull();
	expect(h.feed.newCount).toBeGreaterThan(0);
});

test('coming back to Home after a quiet refresh without a connection tries again by itself', async () => {
	const h = await home({ store: [...put([topic('cats')]), ...cached([pin(1)], ['topic:cats'], HOUR)] });
	h.fakes.router.failWith = 'OFFLINE';
	await h.feed.open();
	await vi.waitFor(() => expect(h.feed.quietError).not.toBeNull());
	expect(h.feed.quietError?.kind).toBe('offline');
	h.fakes.router.failWith = null;
	await h.feed.open();
	await vi.waitFor(() => expect(h.feed.quietError).toBeNull());
});

test('after a refused quiet refresh, coming back does not ask again', async () => {
	const h = await home({ store: [...put([topic('cats')]), ...cached([pin(1)], ['topic:cats'], HOUR)] });
	await h.feed.open();
	h.fakes.router.reply = { status: 429, body: '' };
	await h.feed.retryQuietly();
	const n = h.requests().length;
	await h.feed.open();
	expect(h.requests()).toHaveLength(n);
});

test('after a refused refresh, coming back does not ask again', async () => {
	const h = await home({ store: [...put([topic('cats')]), ...cached([pin(1)], ['topic:cats'], HOUR)] });
	await h.feed.open();
	h.fakes.router.reply = { status: 429, body: '' };
	await h.feed.refresh();
	const n = h.requests().length;
	await h.feed.open();
	await h.settled();
	expect(h.requests()).toHaveLength(n);
});

test('one source failing leaves the others and its own old pictures', async () => {
	const h = await home({ store: put([topic('cats'), topic('gif')]) });
	await h.feed.open();
	await h.feed.view!.list.start();
	const old = h.ids();
	h.fakes.router.handler = failFor(['gif']);
	await h.feed.refresh();
	expect([...h.feed.failures.keys()]).toEqual(['topic:gif']);
	// The other one goes on, so what stays of the old pictures is from the one that failed.
	const kept = h.ids().filter((id) => old.includes(id));
	expect(kept.length).toBeGreaterThan(0);
	expect(kept.length).toBeLessThan(old.length);
	h.fakes.router.handler = null;
	await h.feed.refresh();
	expect(h.feed.failures.size).toBe(0);
});

test('after a new start, old pictures of a failed source are still kept', async () => {
	const mine = pin(1, { board: { id: '5', name: 'Cats', username: 'ann', slug: 'cats' } });
	const follow = [board('5'), topic('dogs')];
	const h = await home({ store: [...put(follow), ...cached([mine, pin(2)], follow.map((f) => f.key), HOUR)] });
	await h.feed.open();
	h.fakes.router.handler = ({ url }) => (url.pathname.includes('BoardFeed') ? 'TIMEOUT' : null);
	await h.feed.refresh();
	expect(h.ids()).toContain('1001');
	expect(h.ids()).not.toContain('1002');
});

test('a new follow leaves the pictures on Home and offers the new ones, also when others are waiting already', async () => {
	const h = await home({ store: [...put([topic('cats')]), ...cached([pin(1)], ['topic:cats'], 1000)] });
	await h.feed.open();
	await vi.waitFor(() => expect(h.feed.newCount).toBeGreaterThan(0));
	const { screen } = h.feed.view!;
	await h.follows.toggle(topic('dogs'));
	await h.feed.open();
	expect(h.feed.newCount).toBe(0);
	await vi.waitFor(() => expect(h.feed.newCount).toBeGreaterThan(0));
	expect(h.queries()).toEqual(['cats', 'dogs', 'cats']);
	expect(h.ids()).toEqual(['1001']);
	expect(h.feed.view!.screen).toBe(screen);
	// Coming back once more asks for nothing.
	await h.feed.open();
	expect(h.queries()).toHaveLength(3);
	h.feed.showNew();
	expect(h.ids()).not.toContain('1001');
	expect(h.kept()?.sourceKeys).toEqual(['topic:dogs', 'topic:cats']);
});

test('coming back while the pictures of a new follow are on their way does not ask again', async () => {
	const h = await home({ store: put([topic('cats')]) });
	await h.feed.open();
	await h.feed.view!.list.start();
	h.fakes.router.delayMs = 30;
	await h.follows.toggle(topic('dogs'));
	await h.feed.open();
	await h.feed.open();
	await vi.waitFor(() => expect(h.feed.newCount).toBeGreaterThan(0));
	expect(h.queries()).toEqual(['cats', 'dogs', 'cats']);
});

test('unfollowing leaves the pictures and offers nothing, and neither does following it again', async () => {
	const h = await home({ store: put([topic('cats'), topic('dogs')]) });
	await h.feed.open();
	await h.feed.view!.list.start();
	const [before, asked] = [h.ids(), h.queries().length];
	await h.follows.toggle(topic('dogs'));
	await h.feed.open();
	expect(h.feed.sources.map((s) => s.name)).toEqual(['Cats']);
	await h.follows.toggle(topic('dogs'));
	await h.feed.open();
	expect(h.ids()).toEqual(before);
	expect(h.queries()).toHaveLength(asked);
	expect(h.feed.newCount).toBe(0);
});

test('pictures of something that was unfollowed again are not offered, whether they wait or are on their way', async () => {
	const h = await home({ store: put([topic('cats')]) });
	await h.feed.open();
	await h.feed.view!.list.start();
	const before = h.ids();
	for (const wait of [true, false]) {
		h.fakes.router.delayMs = wait ? 0 : 30;
		await h.follows.toggle(topic('dogs'));
		await h.feed.open();
		if (wait) await vi.waitFor(() => expect(h.feed.newCount).toBeGreaterThan(0));
		await h.follows.toggle(topic('dogs'));
		await h.feed.open();
		await new Promise((r) => setTimeout(r, 80));
		expect(h.feed.newCount).toBe(0);
		expect(h.ids()).toEqual(before);
		expect(h.kept()?.sourceKeys).toEqual(['topic:cats']);
	}
	// With something else that is new there is something to offer.
	await h.follows.toggle(topic('dogs'));
	await h.feed.open();
	await h.follows.toggle(topic('birds'));
	await h.follows.toggle(topic('dogs'));
	const asked = h.queries().length;
	await h.feed.open();
	await vi.waitFor(() => expect(h.feed.newCount).toBeGreaterThan(0));
	expect(h.queries().slice(asked)).toEqual(['birds', 'cats']);
});

test('a first follow that is taken back leaves the mix as it was', async () => {
	const h = await home();
	const { saveScreen } = await import('../../src/lib/list/index.ts');
	await h.feed.open();
	await h.feed.view!.list.start();
	const { screen, list } = h.feed.view!;
	const before = h.ids();
	saveScreen(screen, list.snapshot(900, null)!);
	// Pictures that are all there already offer nothing, and change nothing either.
	await h.follows.toggle(topic('dogs'));
	await h.feed.open();
	await h.feed.retryQuietly();
	expect(h.feed.newCount).toBe(0);
	await h.follows.toggle(topic('dogs'));
	await h.feed.open();
	expect(h.ids()).toEqual(before);

	const results = [1, 2, 3].map((n) => ({ type: 'pin', id: `9${n}`, images: { '236x': { url: `https://i.pinimg.com/236x/${n}.jpg`, width: 236, height: 300 } } }));
	h.fakes.router.reply = { status: 200, body: JSON.stringify({ resource_response: { status: 'success', data: { results }, bookmark: '-end-' } }) };
	await h.follows.toggle(topic('birds'));
	await h.feed.open();
	await vi.waitFor(() => expect(h.feed.newCount).toBeGreaterThan(0));
	// The offer stays one when somebody comes back from the top.
	saveScreen(screen, list.snapshot(0, null)!);
	await h.feed.open();
	expect(h.feed.newCount).toBeGreaterThan(0);
	const asked = h.queries().length;
	await h.follows.toggle(topic('birds'));
	await h.feed.open();
	await h.settled();
	expect(h.feed.view!.screen).toBe(screen);
	expect(h.ids()).toEqual(before);
	expect(h.feed.newCount).toBe(0);
	expect(h.queries()).toHaveLength(asked);
	expect(h.kept()?.sourceKeys[0]).toBe('explore');
});

test('after a refusal a new follow is asked for once', async () => {
	const h = await home({ store: put([topic('cats')]) });
	await h.feed.open();
	await h.feed.view!.list.start();
	h.fakes.router.reply = { status: 429, body: '' };
	await h.feed.refresh();
	await h.follows.toggle(topic('dogs'));
	await h.feed.open();
	await vi.waitFor(() => expect(h.feed.quietError?.kind).toBe('refused'));
	const asked = h.requests().length;
	await h.feed.open();
	expect(h.requests()).toHaveLength(asked);
});

test('the first follow fills Home, but only for someone who is at the top; without any the mix comes back', async () => {
	const h = await home();
	const { saveScreen } = await import('../../src/lib/list/index.ts');
	const first = async (scrollTop: number) => {
		await h.feed.open();
		await h.feed.view!.list.start();
		const { screen, list } = h.feed.view!;
		saveScreen(screen, list.snapshot(scrollTop, null)!);
		await h.follows.toggle(topic('dogs'));
		await h.feed.open();
		return screen;
	};
	const top = await first(0);
	await h.settled();
	expect(h.feed.view!.screen).not.toBe(top);
	expect(h.kept()?.sourceKeys).toEqual(['topic:dogs']);

	await h.follows.toggle(topic('dogs'));
	await h.feed.open();
	await h.settled();
	expect(h.kept()?.sourceKeys[0]).toBe('explore');

	const place = await first(900);
	await vi.waitFor(() => expect(h.kept()?.sourceKeys).toEqual(['topic:dogs']));
	expect(h.feed.view!.screen).toBe(place);
});

test('with many follows a new one comes first and refreshes take turns', async () => {
	const many = Array.from({ length: 12 }, (_, i) => topic(`t${i}`));
	const h = await home({ store: [...put(many), ...cached([pin(1)], many.map((f) => f.key), 1000)] });
	await h.feed.open();
	await vi.waitFor(() => expect(h.feed.newCount).toBeGreaterThan(0));
	const before = h.queries().length;
	await h.follows.replaceAll([...many, topic('new')]);
	await h.feed.open();
	await vi.waitFor(() => expect(h.feed.newCount).toBeGreaterThan(0));
	expect(h.queries()).toHaveLength(before + 8);
	expect(h.queries().slice(before)).toContain('new');
	await h.feed.refresh();
	expect(h.queries()).toHaveLength(before + 16);
	expect(new Set(h.queries().slice(before)).size).toBeGreaterThan(8);
});

test('a board uses its stored id, and is looked up when that is missing or gone', async () => {
	const h = await home({ store: put([board('5')]) });
	await h.feed.open();
	await h.feed.view!.list.start();
	expect(h.requests().map((r) => [r.resource, r.board_id])).toEqual([['BoardFeedResource', '5']]);

	const none = await home({ store: put([board(null)]) });
	await none.feed.open();
	await none.feed.view!.list.start();
	expect(none.requests().map((r) => r.resource)).toEqual(['BoardResource', 'BoardFeedResource']);

	const gone = await home({ store: put([board('5')]) });
	gone.fakes.router.handler = ({ url }) =>
		url.searchParams.get('data')!.includes('"board_id":"5"') ? { status: 404, body: '{"resource_response":{"error":{"code":40}}}' } : null;
	await gone.feed.open();
	await gone.feed.view!.list.start();
	expect(gone.requests().map((r) => r.resource)).toEqual(['BoardFeedResource', 'BoardResource', 'BoardFeedResource']);
	expect(gone.ids().length).toBeGreaterThan(0);
});

test('each source has its own list, which stays while Home is open and goes with the follow', async () => {
	const h = await home({ store: put([topic('cats'), topic('gif')]) });
	await h.feed.open();
	h.feed.select('topic:gif');
	await h.feed.view!.list.start();
	expect(h.queries()).toEqual(['gif']);
	const { list } = h.feed.view!;
	h.feed.select('all');
	h.feed.select('topic:gif');
	expect(h.feed.view!.list).toBe(list);
	await h.follows.replaceAll([topic('cats')]);
	await h.feed.open();
	expect(h.feed.view!.key).toBe('all');
});

test('a filter that was turned on takes effect on what is already there', async () => {
	const h = await home({ store: [...put([topic('cats')]), ...cached([pin(1, { shopping: true }), pin(2), pin(3, { aiMarked: true })], ['topic:cats'], 1000)] });
	await h.feed.open();
	// AI pictures are left out without having been asked for, also those an earlier version kept.
	expect(h.ids()).toEqual(['1001', '1002']);
	h.fakes.router.failWith = 'OFFLINE';
	await h.settings.set({ hideShopping: true });
	await h.feed.open();
	await h.settled();
	expect(h.ids()).toEqual(['1002']);
});

test('the user refreshing during a quiet refresh wins', async () => {
	const h = await home({ store: [...put([topic('cats')]), ...cached([pin(1)], ['topic:cats'], 7 * HOUR)] });
	h.fakes.router.delayMs = 30;
	await h.feed.open();
	await h.feed.refresh();
	await new Promise((r) => setTimeout(r, 80));
	expect(h.feed.newCount).toBe(0);
	expect(h.ids()).not.toContain('1001');
});

test('Hairstyles mixes two searches, page by page, and one of them is enough', async () => {
	const h = await home();
	const { sourceOf } = await import('../../src/lib/feed/sources.ts');
	const { load } = sourceOf(topic('hairstyles'));
	const first = await load({});
	expect(h.queries()).toEqual(['european hairstyles', 'asian hairstyles']);
	expect(first.items.length).toBeGreaterThan(1);
	expect(first.next).not.toBeNull();
	await load({ cursor: first.next });
	const bookmarks = (h.requests() as { bookmarks?: string[] }[]).slice(2).map((r) => r.bookmarks?.[0]);
	expect(bookmarks).toHaveLength(2);
	expect(bookmarks.every(Boolean)).toBe(true);
	h.fakes.router.handler = failFor(['asian hairstyles']);
	expect((await load({})).items.length).toBeGreaterThan(0);
	h.fakes.router.handler = failFor(['asian hairstyles', 'european hairstyles']);
	await expect(load({})).rejects.toMatchObject({ kind: 'timeout' });
});

test('starting over, as when an instance is turned on or off: nothing from before is shown, now or after a restart', async () => {
	const h = await home({ store: [...put([topic('cats')]), ...cached([pin(1), pin(2)], ['topic:cats'], HOUR)] });
	await h.feed.open();
	expect(h.ids()).toEqual(['1001', '1002']);
	h.feed.startOver();
	await vi.waitFor(() => expect(h.kept()).toBeNull());
	expect(h.feed.view).toBeNull();
	await h.feed.open();
	expect(h.ids()).toEqual([]);
	expect(h.feed.view!.list.phase).toBe('idle');
});

test('with an instance on, Home has only topics; without any it has the mix of the day; people and boards come back after it', async () => {
	const h = await home({ store: put([board('1'), topic('cats')]) });
	h.feed.searchOnly = true;
	expect(h.feed.sources.map((s) => s.key)).toEqual(['topic:cats']);
	expect(h.feed.exploring).toBe(false);
	await h.follows.toggle(topic('cats'));
	expect(h.feed.exploring).toBe(true);
	await h.feed.open();
	await h.feed.view!.list.start();
	expect(h.ids().length).toBeGreaterThan(10);
	expect(new Set(h.requests().map((r) => r.resource))).toEqual(new Set(['BaseSearchResource']));
	// The board has no tab to open.
	h.feed.select('board:ann/cats');
	expect(h.feed.view!.key).toBe('all');
	h.feed.searchOnly = false;
	expect(h.feed.sources.map((s) => s.key)).toEqual(['board:ann/cats']);
});

test('the mix of the day goes on after midnight, and a refresh brings the new day', async () => {
	vi.useFakeTimers({ now: new Date(2026, 11, 23, 23, 50), toFake: ['Date'] });
	onTestFinished(() => void vi.useRealTimers());
	const h = await home();
	const { topicSearches, topicsOfDay } = await import('../../src/lib/data/topics.ts');
	const of = (d: number) => topicsOfDay(new Date(2026, 11, d)).flatMap((t) => topicSearches(t.name)).toSorted();
	const since = (n: number) => [...new Set(h.queries().slice(n))].toSorted();
	await h.feed.open();
	const { list } = h.feed.view!;
	await list.start();
	const n = list.items.length;
	const asked = h.queries().length;

	vi.setSystemTime(new Date(2026, 11, 24, 0, 10));
	await list.more();
	expect(list.items.length).toBeGreaterThan(n);
	expect(since(asked)).toEqual(of(23));

	h.fakes.router.failWith = 'OFFLINE';
	await h.feed.refresh();
	h.fakes.router.failWith = null;
	const more = h.queries().length;
	await list.goOn();
	expect(since(more)).toEqual(of(23));
	const last = h.queries().length;
	await h.feed.refresh();
	expect(since(last)).toEqual(of(24));
	await list.goOn();
	expect(since(last)).toEqual(of(24));
});
