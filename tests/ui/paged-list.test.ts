import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ApiError, type Page } from '../../src/lib/api/types.ts';
import { clearScreens, fixedList, loadScreen, pagedList, saveScreen } from '../../src/lib/list/index.ts';

interface Item { id: string }
const page = (ids: string, next: string | null): Page<Item> => ({ items: [...ids].map((id) => ({ id })), next });
const ids = (l: { items: Item[] }) => l.items.map((i) => i.id).join('');

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
});
afterEach(() => {
	vi.useRealTimers();
	clearScreens();
});

/** Runs an action to its end, passing the pauses between automatic loads. */
async function done(p: Promise<void>) {
	await vi.advanceTimersByTimeAsync(3000);
	await p;
}

test('pages are added without repeats, also within one page', async () => {
	const pages: Record<string, Page<Item>> = { null: page('aab', '2'), 2: page('bcc', '3'), 3: page('cd', null) };
	const l = pagedList({ load: async (c) => pages[String(c)] });
	expect(l.phase).toBe('idle');
	await done(l.start());
	expect([ids(l), l.phase]).toEqual(['ab', 'ready']);
	await done(l.more());
	await done(l.more());
	expect([ids(l), l.phase]).toEqual(['abcd', 'end']);
	const before = l.items;
	await done(l.more());
	expect(l.items).toBe(before);
});

test('a repeated cursor ends the list, directly or in a circle', async () => {
	const load = vi.fn(async (c: string | null) => page('xyz'.charAt(Number(c ?? 0)) || 'x', c === '1' ? '1' : '1'));
	const l = pagedList({ load });
	await done(l.start());
	await done(l.more());
	expect(l.phase).toBe('end');
	expect(load).toHaveBeenCalledTimes(2);

	const next: Record<string, string> = { null: 'A', A: 'B', B: 'A' };
	const circle = pagedList({ load: async (c) => page(`${String(c)[0]}`, next[String(c)]) });
	await done(circle.start());
	await done(circle.more());
	await done(circle.more());
	expect([ids(circle), circle.phase]).toEqual(['nAB', 'end']);
});

test('three pages in a row with nothing new stop until a tap', async () => {
	let n = 0;
	const load = vi.fn(async () => (n++ === 0 ? page('a', 'c0') : page(n === 6 ? 'z' : 'a', `c${n}`)));
	const l = pagedList({ load });
	await done(l.start());
	await done(l.more());
	expect(load).toHaveBeenCalledTimes(4);
	expect([ids(l), l.phase, l.stalled]).toEqual(['a', 'ready', true]);
	for (let i = 0; i < 50; i++) await done(l.more());
	expect(load).toHaveBeenCalledTimes(4);
	await done(l.retry());
	expect([ids(l), l.stalled]).toEqual(['az', false]);
	expect(load).toHaveBeenCalledTimes(6);
});

test('automatic loads are at least 400 ms apart; a tap is not held up', async () => {
	const at: number[] = [];
	let n = 0;
	const l = pagedList({
		load: async () => {
			at.push(performance.now());
			return page(String.fromCharCode(97 + n++), `c${n}`);
		}
	});
	await l.start();
	const second = l.more();
	void l.more();
	await vi.advanceTimersByTimeAsync(399);
	expect(at).toHaveLength(1);
	await vi.advanceTimersByTimeAsync(1);
	await second;
	expect(at).toHaveLength(2);
	expect(at[1] - at[0]).toBeGreaterThanOrEqual(400);
	await l.refresh();
	expect(at).toHaveLength(3);
});

test('hidden items are left out and counted; an empty first page is skipped', async () => {
	const pages: Record<string, Page<Item>> = { null: page('xx', '2'), 2: page('xab', null) };
	const l = pagedList({ load: async (c) => pages[String(c)], leaveOut: (i) => (i.id === 'x' ? 'ai' : null) });
	await done(l.start());
	expect([ids(l), l.leftOut, l.phase]).toEqual(['ab', { hidden: 0, ai: 1, products: 0 }, 'end']);
});

test('a list in which everything was left out is not kept as an empty one', async () => {
	const all = pagedList({ load: async () => page('x', null), leaveOut: () => 'ai' });
	await done(all.start());
	expect([all.leftOut.ai, all.snapshot(0, null)]).toEqual([1, null]);
	const none = pagedList({ load: async () => page('', null) });
	await done(none.start());
	expect(none.snapshot(0, null)).toMatchObject({ items: [] });
});

test('a failure while loading more keeps the items and is retried from the same place', async () => {
	let broken = true;
	const seen: (string | null)[] = [];
	const l = pagedList({
		load: async (c) => {
			seen.push(c);
			if (c === '2' && broken) throw new ApiError('timeout');
			return c === null ? page('ab', '2') : page('cd', null);
		}
	});
	await done(l.start());
	await done(l.more());
	expect([ids(l), l.moreError?.kind, l.error]).toEqual(['ab', 'timeout', null]);
	await done(l.more());
	expect(seen).toEqual([null, '2']);
	broken = false;
	await done(l.retry());
	expect([ids(l), l.moreError, seen]).toEqual(['abcd', null, [null, '2', '2']]);
});

test('the first load can fail and be retried; anything that is not an ApiError counts as unreadable', async () => {
	let n = 0;
	const l = pagedList({
		load: async () => {
			if (n++ === 0) throw new TypeError('x');
			return page('a', null);
		}
	});
	await done(l.start());
	expect([l.error?.kind, l.phase]).toEqual(['unreadable', 'idle']);
	await done(l.retry());
	expect([ids(l), l.error, l.phase]).toEqual(['a', null, 'end']);
});

test('a new try that fails at once is seen for a moment; one that works does not wait', async () => {
	let broken = true;
	const l = pagedList({
		load: async () => {
			if (broken) throw new ApiError('offline');
			return page('a', null);
		}
	});
	await l.start();
	expect(l.error?.kind).toBe('offline');
	const p = l.retry();
	await vi.advanceTimersByTimeAsync(590);
	expect([l.error, l.phase]).toEqual([null, 'first']);
	await vi.advanceTimersByTimeAsync(20);
	await p;
	expect([l.error?.kind, l.phase]).toEqual(['offline', 'idle']);
	broken = false;
	await l.retry();
	expect([ids(l), l.phase]).toEqual(['a', 'end']);
});

test('refresh keeps the old items until the new ones are there, and keeps them when it fails', async () => {
	let answer: () => Promise<Page<Item>> = async () => page('ab', '2');
	const l = pagedList({ load: () => answer() });
	await done(l.start());
	let finish!: (p: Page<Item>) => void;
	answer = () => new Promise((go) => (finish = go));
	const p = l.refresh();
	expect([ids(l), l.refreshing, l.phase]).toEqual(['ab', true, 'ready']);
	finish(page('cb', null));
	await done(p);
	expect([ids(l), l.refreshing, l.phase]).toEqual(['cb', false, 'end']);
	answer = async () => {
		throw new ApiError('offline');
	};
	await done(l.refresh());
	expect([ids(l), l.error?.kind, l.phase]).toEqual(['cb', 'offline', 'end']);
});

test('an error that does not matter any more can be taken away, and the items stay', async () => {
	let fail = false;
	const l = pagedList<{ id: string }>({
		load: async () => {
			if (fail) throw new ApiError('offline');
			return { items: [{ id: 'a' }], next: null };
		}
	});
	await l.start();
	fail = true;
	await l.refresh();
	expect(l.error?.kind).toBe('offline');
	l.forgetError();
	expect([l.error, l.items.length]).toEqual([null, 1]);
});

test('a late answer after refresh, cancel or dispose changes nothing, and the signal is raised', async () => {
	const waiting: { signal: AbortSignal; finish: (p: Page<Item>) => void }[] = [];
	const l = pagedList({ load: (_c, signal) => new Promise<Page<Item>>((finish) => waiting.push({ signal, finish })) });
	void l.start();
	waiting[0].finish(page('ab', '2'));
	await vi.advanceTimersByTimeAsync(500);
	void l.more();
	await vi.advanceTimersByTimeAsync(500);
	void l.refresh();
	expect(waiting[1].signal.aborted).toBe(true);
	waiting[2].finish(page('new', null));
	await vi.advanceTimersByTimeAsync(0);
	waiting[1].finish(page('old', null));
	await vi.advanceTimersByTimeAsync(0);
	expect([ids(l), l.phase]).toEqual(['new', 'end']);

	void l.refresh();
	l.cancel();
	expect([l.error?.kind, l.refreshing, ids(l)]).toEqual(['cancelled', false, 'new']);
	void l.retry();
	l.dispose();
	waiting[4].finish(page('zz', null));
	await vi.advanceTimersByTimeAsync(0);
	expect(ids(l)).toBe('new');
	await l.refresh();
	expect(waiting).toHaveLength(5);
});

test('a snapshot brings back items, place and next page; an unfinished list has none', async () => {
	const load = vi.fn(async (c: string | null) => (c === null ? page('ab', '2') : page('bcd', null)));
	const first = pagedList({ load });
	expect(first.snapshot(0, null)).toBeNull();
	await done(first.start());
	saveScreen('k', first.snapshot(1234, 'b')!);
	const back = loadScreen<Item>('k');
	expect(back).toMatchObject({ scrollTop: 1234, topId: 'b' });
	const l = pagedList({ load, initial: back! });
	await done(l.start());
	expect([ids(l), l.phase]).toEqual(['ab', 'ready']);
	expect(load).toHaveBeenCalledTimes(1);
	await done(l.more());
	expect([ids(l), l.phase]).toEqual(['abcd', 'end']);
});

test('forty screens are kept, the least used goes first', () => {
	const s = { items: [], cursor: null, scrollTop: 0, topId: null };
	const keys = Array.from({ length: 41 }, (_, i) => String(i));
	for (const k of keys.slice(0, 40)) saveScreen(k, s);
	loadScreen('0');
	saveScreen('40', s);
	expect(keys.filter((k) => !loadScreen(k))).toEqual(['1']);
});

test('fixedList drops repeats', () => {
	expect(ids(fixedList(() => page('abab', null).items))).toBe('ab');
});

test('going on at the end keeps the items, also after a refresh that failed', async () => {
	let offline = false;
	const load = vi.fn(async (c: string | null) => {
		if (offline) throw new ApiError('offline');
		return page(c === null ? 'ab' : 'cd', c === null ? '2' : null);
	});
	const l = pagedList({ load });
	await done(l.start());
	offline = true;
	await done(l.refresh());
	await done(l.more());
	expect([l.error?.kind, l.moreError?.kind, ids(l)]).toEqual(['offline', 'offline', 'ab']);
	offline = false;
	await done(l.goOn());
	expect([ids(l), l.moreError]).toEqual(['abcd', null]);
	expect(load).toHaveBeenLastCalledWith('2', expect.anything());
	// The message above the list still means the refresh.
	await done(l.retry());
	expect([ids(l), l.error]).toEqual(['ab', null]);
});

test('a list with nothing but hidden items is loaded again once they may be shown', async () => {
	let hides = true;
	const load = vi.fn(async () => page('ab', null));
	const l = pagedList({ load, leaveOut: () => (hides ? 'hidden' : null) });
	await done(l.start());
	await done(l.start());
	expect([ids(l), l.leftOut.hidden]).toEqual(['', 2]);
	expect(load).toHaveBeenCalledTimes(1);
	hides = false;
	await done(l.start());
	expect([ids(l), l.leftOut.hidden, l.phase]).toEqual(['ab', 0, 'end']);
	await done(l.start());
	expect(load).toHaveBeenCalledTimes(2);
});
