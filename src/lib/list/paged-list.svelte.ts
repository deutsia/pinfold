import { newTry } from '../api/new-try.ts';
import { ApiError, type Page } from '../api/types.ts';
import type { LeftOut } from './allow.ts';
import type { Snapshot } from './screens.ts';

export interface PagedList<T extends { id: string }> {
	readonly items: T[]; readonly phase: 'idle' | 'first' | 'ready' | 'more' | 'end';
	readonly error: ApiError | null;       // first load or refresh failed
	readonly moreError: ApiError | null;   // items stay
	/** How many items were left out, and why. */
	readonly leftOut: Readonly<Record<LeftOut, number>>;
	/** Loads the first page. Again for a list that is empty only because of a choice that was taken back since. */
	start(): Promise<void>;
	more(): Promise<void>;
	/** After a failed first load or refresh. What is shown is replaced. */
	retry(): Promise<void>;
	/** Asked for at the end of the list: the next page, whatever became of a refresh. */
	goOn(): Promise<void>;
	refresh(): Promise<void>; dispose(): void;
}
/** What pagedList adds to the agreed interface. */
export interface PagedListExtras<T> {
	/** Stopped after several pages without anything new. goOn() goes on. */
	readonly stalled: boolean;
	readonly refreshing: boolean;
	/** Stops a running load. The list can be retried. */
	cancel(): void;
	/** The items were loaded some other way, or something else says what went wrong. */
	forgetError(): void;
	/** Null while there is nothing worth keeping. */
	snapshot(scrollTop: number, topId: string | null): Snapshot<T> | null;
}
export type FullPagedList<T extends { id: string }> = PagedList<T> & PagedListExtras<T>;

export const NONE_LEFT_OUT: Readonly<Record<LeftOut, number>> = { hidden: 0, ai: 0, products: 0 };
const EMPTY_PAGES = 3;
const MIN_GAP_MS = 400;

const asApiError = (e: unknown) => (e instanceof ApiError ? e : new ApiError('unreadable'));

export function pagedList<T extends { id: string }>(o: {
	load: (cursor: string | null, signal: AbortSignal) => Promise<Page<T>>;
	/** Says why an item is not wanted, or null. */
	leaveOut?: (item: T) => LeftOut | null;
	initial?: Snapshot<T> | null;
}): FullPagedList<T> {
	const { load, leaveOut = () => null, initial } = o;
	type Phase = PagedList<T>['phase'];

	let items = $state.raw<T[]>(initial ? unique(initial.items) : []);
	let phase = $state<Phase>(!initial ? 'idle' : initial.cursor === null ? 'end' : 'ready');
	let error = $state.raw<ApiError | null>(null);
	let moreError = $state.raw<ApiError | null>(null);
	let leftOut = $state.raw(NONE_LEFT_OUT);
	let stalled = $state(false);
	let refreshing = $state(false);

	let cursor = initial?.cursor ?? null;
	let used = new Set<string>();
	/** What was left out of a list that has nothing else. */
	let missing: T[] = [];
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
		const again = (more ? moreError : error) !== null;

		if (more) moreError = null;
		else error = null;
		if (kind === 'first') missing = [];
		if (kind === 'refresh') refreshing = true;
		else phase = kind;

		let at = more ? cursor : null;
		const usedNow = more ? used : new Set<string>();
		const ids = new Set(more ? items.map((i) => i.id) : []);
		const fresh: T[] = [];
		const out = more ? [...missing] : [];
		const dropped = { ...(more ? leftOut : NONE_LEFT_OUT) };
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
				const answer = await newTry(again, load(at, mine.signal));
				if (!live()) return;
				if (at !== null) usedNow.add(at);
				for (const item of answer.items) {
					if (ids.has(item.id)) continue;
					ids.add(item.id);
					const why = leaveOut(item);
					if (why) {
						dropped[why]++;
						out.push(item);
					} else fresh.push(item);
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
				leftOut = dropped;
				missing = items.length > 0 ? [] : out;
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
		leftOut = dropped;
		missing = items.length > 0 ? [] : out;
		stalled = !done && fresh.length === 0;
		moreError = null;
		phase = done ? 'end' : 'ready';
	}

	const list: FullPagedList<T> = {
		get items() { return items; },
		get phase() { return phase; },
		get error() { return error; },
		get moreError() { return moreError; },
		get leftOut() { return leftOut; },
		get stalled() { return stalled; },
		get refreshing() { return refreshing; },
		async start() {
			const isBack = !current && missing.some((i) => leaveOut(i) === null);
			if ((phase === 'idle' && !error) || isBack) await run('first', true);
		},
		async more() {
			if (phase === 'ready' && !moreError && !stalled && !refreshing) await run('more', false);
		},
		async retry() {
			if (refreshing || phase === 'first' || phase === 'more') return;
			if (error || phase === 'idle') await run(phase === 'idle' ? 'first' : 'refresh', true);
			else await list.goOn();
		},
		async goOn() {
			if (phase === 'ready' && !refreshing) await run('more', true);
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
		forgetError() {
			error = null;
		},
		snapshot(scrollTop, topId) {
			// An empty list would come back without knowing that something was left out.
			const nothing = items.length === 0 && Object.values(leftOut).some((n) => n > 0);
			return phase === 'idle' || phase === 'first' || nothing ? null : { items, cursor, scrollTop, topId };
		},
		dispose() {
			disposed = true;
			stop();
		}
	};
	return list;
}

/** Loads again what shows only that it failed. False when there is nothing like that. */
export function retryFailed(list: PagedList<{ id: string }>): boolean {
	const failed = list.items.length === 0 && (list.error ?? list.moreError) !== null;
	if (failed) void list.retry();
	return failed;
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
		phase: 'end', error: null, moreError: null, leftOut: NONE_LEFT_OUT,
		start: nothing, more: nothing, retry: nothing, goOn: nothing, refresh: nothing, dispose() {}
	};
}
