import { ApiError, type Page } from '../api/types.ts';
import type { Snapshot } from './screens.ts';

export interface PagedList<T extends { id: string }> {
	readonly items: T[]; readonly phase: 'idle' | 'first' | 'ready' | 'more' | 'end';
	readonly error: ApiError | null;       // first load or refresh failed
	readonly moreError: ApiError | null;   // items stay
	readonly hiddenCount: number;
	start(): Promise<void>; more(): Promise<void>; retry(): Promise<void>; refresh(): Promise<void>; dispose(): void;
}
/** What pagedList adds to the agreed interface. */
export interface PagedListExtras<T> {
	/** Stopped after several pages without anything new. retry() goes on. */
	readonly stalled: boolean;
	readonly refreshing: boolean;
	/** Stops a running load. The list can be retried. */
	cancel(): void;
	/** Null while there is nothing worth keeping. */
	snapshot(scrollTop: number, topId: string | null): Snapshot<T> | null;
}
export type FullPagedList<T extends { id: string }> = PagedList<T> & PagedListExtras<T>;

const EMPTY_PAGES = 3;
const MIN_GAP_MS = 400;

const asApiError = (e: unknown) => (e instanceof ApiError ? e : new ApiError('unreadable'));

export function pagedList<T extends { id: string }>(o: {
	load: (cursor: string | null, signal: AbortSignal) => Promise<Page<T>>;
	allow?: (item: T) => boolean;
	initial?: Snapshot<T> | null;
}): FullPagedList<T> {
	const { load, allow = () => true, initial } = o;
	type Phase = PagedList<T>['phase'];

	let items = $state.raw<T[]>(initial ? unique(initial.items) : []);
	let phase = $state<Phase>(!initial ? 'idle' : initial.cursor === null ? 'end' : 'ready');
	let error = $state.raw<ApiError | null>(null);
	let moreError = $state.raw<ApiError | null>(null);
	let hiddenCount = $state(0);
	let stalled = $state(false);
	let refreshing = $state(false);

	let cursor = initial?.cursor ?? null;
	let used = new Set<string>();
	let lastLoad = -Infinity;
	let current: AbortController | null = null;
	let disposed = false;

	function unique(list: T[]): T[] {
		const ids = new Set<string>();
		return list.filter((i) => !ids.has(i.id) && ids.add(i.id));
	}

	/** Ends the running load, if any, and puts the phase back to what it was before it. */
	function stop() {
		current?.abort();
		current = null;
		refreshing = false;
		if (phase === 'first') phase = 'idle';
		if (phase === 'more') phase = 'ready';
	}

	async function run(kind: 'first' | 'more' | 'refresh', byUser: boolean) {
		if (disposed) return;
		stop();
		const mine = (current = new AbortController());
		const live = () => current === mine;
		const more = kind === 'more';

		if (more) moreError = null;
		else error = null;
		if (kind === 'refresh') refreshing = true;
		else phase = kind;

		let at = more ? cursor : null;
		const usedNow = more ? used : new Set<string>();
		const ids = new Set(more ? items.map((i) => i.id) : []);
		const fresh: T[] = [];
		let dropped = 0;
		let done = false;
		let wait = !byUser;

		try {
			for (let page = 1; ; page++) {
				const left = lastLoad + MIN_GAP_MS - performance.now();
				if (wait && left > 0) {
					await new Promise((go) => setTimeout(go, left));
					if (!live()) return;
				}
				wait = true;
				lastLoad = performance.now();
				const answer = await load(at, mine.signal);
				if (!live()) return;
				if (at !== null) usedNow.add(at);
				for (const item of answer.items) {
					if (ids.has(item.id)) continue;
					ids.add(item.id);
					if (allow(item)) fresh.push(item);
					else dropped++;
				}
				done = answer.next === null || answer.next === at || usedNow.has(answer.next);
				if (!done) at = answer.next;
				if (done || fresh.length > 0 || page >= EMPTY_PAGES) break;
			}
		} catch (e) {
			if (!live()) return;
			current = null;
			refreshing = false;
			if (more) {
				cursor = at;
				hiddenCount += dropped;
				moreError = asApiError(e);
				phase = 'ready';
			} else {
				error = asApiError(e);
				if (kind === 'first') phase = 'idle';
			}
			return;
		}

		current = null;
		refreshing = false;
		cursor = done ? null : at;
		used = usedNow;
		items = more ? [...items, ...fresh] : fresh;
		hiddenCount = more ? hiddenCount + dropped : dropped;
		stalled = !done && fresh.length === 0;
		moreError = null;
		phase = done ? 'end' : 'ready';
	}

	const list: FullPagedList<T> = {
		get items() { return items; },
		get phase() { return phase; },
		get error() { return error; },
		get moreError() { return moreError; },
		get hiddenCount() { return hiddenCount; },
		get stalled() { return stalled; },
		get refreshing() { return refreshing; },
		async start() {
			if (phase === 'idle' && !error) await run('first', true);
		},
		async more() {
			if (phase === 'ready' && !moreError && !stalled && !refreshing) await run('more', false);
		},
		async retry() {
			if (refreshing || phase === 'first' || phase === 'more') return;
			if (error || phase === 'idle') await run(phase === 'idle' ? 'first' : 'refresh', true);
			else if (phase === 'ready') await run('more', true);
		},
		async refresh() {
			if (refreshing || phase === 'first') return;
			await run(phase === 'idle' ? 'first' : 'refresh', true);
		},
		cancel() {
			if (!current) return;
			const kind = phase;
			stop();
			if (kind === 'more') moreError = new ApiError('cancelled');
			else error = new ApiError('cancelled');
		},
		snapshot: (scrollTop, topId) =>
			phase === 'idle' || phase === 'first' ? null : { items, cursor, scrollTop, topId },
		dispose() {
			disposed = true;
			stop();
		}
	};
	return list;
}

/** A list that is already on the phone (library, history), in the shape PinGrid takes. */
export function fixedList<T extends { id: string }>(read: () => T[]): PagedList<T> {
	const items = $derived.by(() => {
		const ids = new Set<string>();
		return read().filter((i) => !ids.has(i.id) && ids.add(i.id));
	});
	const nothing = async () => {};
	return {
		get items() { return items; },
		phase: 'end', error: null, moreError: null, hiddenCount: 0,
		start: nothing, more: nothing, retry: nothing, refresh: nothing, dispose() {}
	};
}
