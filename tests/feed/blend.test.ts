import { expect, test, vi } from 'vitest';
import { ApiError, type FailureKind, type Page, type Pin } from '../../src/lib/api/index.ts';
import { blend, fromTheStart, interleave, type Round } from '../../src/lib/feed/blend.ts';
import type { Source } from '../../src/lib/feed/sources.ts';
import { pin } from '../data/helpers.ts';

const live = () => new AbortController().signal;
const ids = (p: { items: Pin[] }) => p.items.map((x) => x.id);

/** A source whose pages are given; `null` pages fail. */
function source(key: string, base: number, pages: (number | FailureKind)[]) {
	const load = vi.fn(async ({ cursor }: { cursor?: string | null }): Promise<Page<Pin>> => {
		const n = cursor ? Number(cursor) : 0;
		const size = pages[n];
		if (typeof size === 'string') throw new ApiError(size);
		return {
			items: Array.from({ length: size }, (_, i) => pin(base + n * 100 + i)),
			next: n + 1 < pages.length ? String(n + 1) : null
		};
	});
	return { key, name: key, load } satisfies Source;
}

test('takes one of each in turn and drops repeats', () => {
	const [a, b, c, d] = [1, 2, 3, 4].map((n) => pin(n));
	expect(interleave([[a, b], [c, a, d]]).map((p) => p.id)).toEqual([a.id, c.id, b.id, d.id]);
	expect(interleave([])).toEqual([]);
});

test('every source keeps its own bookmark until it ends', async () => {
	const a = source('a', 1000, [2, 1]);
	const b = source('b', 5000, [1, 1, 1]);
	const load = blend({ sources: () => [a, b] });
	const one = await load(null, live());
	expect(ids(one)).toEqual(['2000', '6000', '2001']);
	const two = await load(one.next, live());
	expect(ids(two)).toEqual(['2100', '6100']);
	const three = await load(two.next, live());
	expect(ids(three)).toEqual(['6200']);
	expect(three.next).toBeNull();
	expect(a.load).toHaveBeenCalledTimes(2);
});

test('asks at most 8 sources at first and 4 later, and everybody gets a turn', async () => {
	const all = Array.from({ length: 13 }, (_, i) => source(`s${i}`, i * 1000, [1, 1]));
	const load = blend({ sources: () => all });
	const asked = () => all.reduce((n, s) => n + s.load.mock.calls.length, 0);
	let page = await load(null, live());
	expect(asked()).toBe(8);
	page = await load(page.next, live());
	expect(asked()).toBe(12);
	page = await load(page.next, live());
	expect(all.every((s) => s.load.mock.calls.length > 0)).toBe(true);
});

test('a source that fails leaves the others, shows its old pictures, and is tried once more', async () => {
	const good = source('good', 1000, [1, 1, 1, 1]);
	const bad = source('bad', 5000, ['timeout']);
	const rounds: Round[] = [];
	const load = blend({ sources: () => [good, bad], old: (k) => (k === 'bad' ? [pin(9)] : []), done: (r) => rounds.push(r) });
	const one = await load(null, live());
	expect(ids(one)).toEqual(['2000', '1009']);
	expect(rounds[0].asked.map((a) => [a.key, a.error?.kind])).toEqual([['good', undefined], ['bad', 'timeout']]);
	const two = await load(one.next, live());
	expect(ids(two)).toEqual(['2100']);
	await load(two.next, live());
	expect(bad.load).toHaveBeenCalledTimes(2);
});

test('something an instance cannot do is not asked again', async () => {
	const good = source('good', 1000, [1, 1]);
	const board = source('board', 5000, ['not-on-route']);
	const load = blend({ sources: () => [good, board] });
	await load((await load(null, live())).next, live());
	expect(board.load).toHaveBeenCalledTimes(1);
});

test('when all fail it throws and reports nothing as done', async () => {
	const done = vi.fn();
	const load = blend({ sources: () => [source('a', 0, ['not-found']), source('b', 0, ['refused'])], done });
	await expect(load(null, live())).rejects.toMatchObject({ kind: 'refused' });
	expect(done).not.toHaveBeenCalled();
});

/** A list that starts with 8 sources and goes on with those that are given. */
async function goingOn(rest: Source[]) {
	const start = Array.from({ length: 8 }, (_, i) => source(`s${i}`, i * 1000, [1]));
	const load = blend({ sources: () => [...start, ...rest] });
	return { load, next: (await load(null, live())).next };
}
/** Pinterest shows them only with an account. */
const needsAccount = (key: string) => ({ key, name: key, load: vi.fn(async (): Promise<Page<Pin>> => { throw new ApiError('refused', 412); }) });

test('further down, people that need an account and boards that are gone do not stand in the way', async () => {
	const last = source('last', 50_000, [1]);
	const people = ['w', 'x', 'y'].map(needsAccount);
	const { load, next } = await goingOn([...people, source('gone', 0, ['not-found']), last]);
	const one = await load(next, live());
	expect(one.items).toEqual([]);
	const two = await load(one.next, live());
	expect(ids(two)).toEqual(['51000']);
	expect(two.next).toBeNull();
	expect(people.map((p) => p.load.mock.calls.length)).toEqual([2, 2, 2]);
});

test('further down, four that never answer are passed when the next ones do', async () => {
	const { load, next } = await goingOn([...'wxyz'].map((k) => source(k, 0, ['timeout'])).concat(source('last', 50_000, [1])));
	const one = await load(next, live());
	expect(ids(one)).toEqual(['51000']);
	expect(JSON.parse(one.next!)).toEqual([...'wxyz'].map((k) => [k, null, 1]));
});

test('further down, nobody is dropped while nothing answers, and too many requests are not made more', async () => {
	const asked = async (kinds: (FailureKind | ApiError)[]) => {
		const load = vi.fn();
		const all = Array.from({ length: 20 }, (_, i): Source => ({
			key: `x${i}`, name: '',
			load: async () => {
				load();
				const kind = kinds[i % kinds.length];
				throw kind instanceof ApiError ? kind : new ApiError(kind, 500);
			}
		}));
		const list = await goingOn(all);
		await expect(list.load(list.next, live())).rejects.toBeInstanceOf(ApiError);
		return load.mock.calls.length;
	};
	expect(await asked(['timeout'])).toBe(8);
	expect(await asked(['refused'])).toBe(8);
	expect(await asked([new ApiError('refused', 429)])).toBe(4);
	expect(await asked(['offline'])).toBeLessThanOrEqual(4);
	expect(await asked([new ApiError('refused', 412), 'offline'])).toBeLessThanOrEqual(4);
});

test('without a route the remaining sources are not asked', async () => {
	const all = Array.from({ length: 8 }, (_, i) => source(`s${i}`, 0, ['route-down']));
	await expect(blend({ sources: () => all })(null, live())).rejects.toMatchObject({ kind: 'route-down' });
	expect(all.filter((s) => s.load.mock.calls.length > 0).length).toBeLessThanOrEqual(4);
});

test('a bookmark that repeats ends the source, and an unfollowed one is skipped', async () => {
	const stuck: Source = { key: 'stuck', name: '', load: async () => ({ items: [pin(1)], next: 'x' }) };
	const other = source('other', 5000, [1, 1]);
	let sources: Source[] = [stuck, other];
	const load = blend({ sources: () => sources });
	const one = await load(null, live());
	sources = [stuck];
	const two = await load(one.next, live());
	expect(two.next).toBeNull();
	expect(other.load).toHaveBeenCalledTimes(1);
});

test('stopping says cancelled', async () => {
	const stop = new AbortController();
	const slow: Source = { key: 'a', name: '', load: async () => (stop.abort(), { items: [pin(1)], next: null }) };
	await expect(blend({ sources: () => [slow] })(null, stop.signal)).rejects.toMatchObject({ kind: 'cancelled' });
	expect(fromTheStart([])).toBeNull();
});
