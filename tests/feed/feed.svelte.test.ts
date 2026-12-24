import { expect, test, vi } from 'vitest';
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

test('fresh pictures from the last time are shown without a request', async () => {
	const h = await home({ store: [...put([topic('cats')]), ...cached([pin(1), pin(2)], ['topic:cats'], HOUR)] });
	await h.feed.open();
	expect(h.ids()).toEqual(['1001', '1002']);
	await h.feed.view!.list.start();
	expect(h.requests()).toHaveLength(0);
	await h.feed.view!.list.more();
	expect(h.ids().length).toBeGreaterThan(5);
	expect(h.ids().slice(0, 2)).toEqual(['1001', '1002']);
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
	// The next visit tries again by itself.
	h.fakes.router.failWith = null;
	await h.feed.open();
	await h.settled();
	expect(h.feed.view!.list.error).toBeNull();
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
	await h.feed.open();
	h.fakes.router.failWith = 'OFFLINE';
	await h.feed.retryQuietly();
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
	expect(new Set(h.ids())).toEqual(new Set(old));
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

test('following and unfollowing changes Home on the next visit', async () => {
	const h = await home({ store: [...put([topic('cats')]), ...cached([pin(1)], ['topic:cats'], 1000)] });
	await h.feed.open();
	await h.follows.replaceAll([topic('dogs')]);
	await h.feed.open();
	await h.settled();
	expect(h.queries()).toEqual(['dogs']);
	expect(h.ids()).not.toContain('1001');
	expect(h.kept()?.sourceKeys).toEqual(['topic:dogs']);
});

test('with many follows a new one comes first and refreshes take turns', async () => {
	const many = Array.from({ length: 12 }, (_, i) => topic(`t${i}`));
	const h = await home({ store: [...put(many), ...cached([pin(1)], many.map((f) => f.key), 1000)] });
	await h.feed.open();
	await h.follows.replaceAll([...many, topic('new')]);
	await h.feed.open();
	await h.settled();
	expect(h.queries()).toHaveLength(8);
	expect(h.queries()).toContain('new');
	await h.feed.refresh();
	expect(h.queries()).toHaveLength(16);
	expect(new Set(h.queries()).size).toBeGreaterThan(8);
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
