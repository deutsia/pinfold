// Mixes the pictures of several sources into one list. Each source has its own bookmark, all of them travel in the cursor.
import { ApiError, toApiError, type FailureKind, type Page, type Pin } from '../api/index.ts';
import type { Source } from './sources.ts';

/** Sources asked for the first pictures, and for each further round. */
export const FIRST_ROUND = 8;
export const NEXT_ROUND = 4;
const AT_ONCE = 4;
const TRIES = 2;

/** The same for every source, so asking the others is pointless. */
const FOR_ALL = new Set<FailureKind>(['route-blocked', 'route-down', 'offline']);
/** Asking again will not help. */
const FINAL = new Set<FailureKind>(['not-on-route', 'not-found', 'cancelled']);
/** The connection, or too many requests: more of them would only make it worse. An instance says so without a status. */
const isForAll = ({ kind, status }: ApiError) => FOR_ALL.has(kind) || (kind === 'refused' && (status === 429 || status === 0));
/** It is gone, or only shown with an account. Whoever says so works, and so may the other sources. */
const isItsOwn = ({ kind, status }: ApiError) => kind === 'not-found' || (kind === 'refused' && (status === 401 || status === 412));

/** A source waiting for its turn: key, bookmark (null = from the start), failures in a row. */
type Waiting = [key: string, bookmark: string | null, failures: number];

export interface Round {
	first: boolean;
	pins: Pin[];
	/** Every source that was asked, with its error if it failed. */
	asked: { key: string; error: ApiError | null; pins: Pin[] }[];
}

const encode = (queue: Waiting[]) => (queue.length > 0 ? JSON.stringify(queue) : null);
/** A list that already shows pictures goes on from here. What it has already is dropped by the list. */
export const fromTheStart = (sources: Source[]) => encode(sources.map((s) => [s.key, null, 0]));

/** One of each in turn, so that no source fills the top. */
export function interleave(lanes: Pin[][]): Pin[] {
	const out: Pin[] = [];
	const ids = new Set<string>();
	const longest = Math.max(0, ...lanes.map((l) => l.length));
	for (let i = 0; i < longest; i++) {
		for (const lane of lanes) {
			const pin = lane[i];
			if (!pin || ids.has(pin.id)) continue;
			ids.add(pin.id);
			out.push(pin);
		}
	}
	return out;
}

export function blend(o: {
	/** In the order in which they should be asked. `first` when a list starts, false while it goes on. */
	sources: (first: boolean) => Source[];
	/** Shown in place of a source that failed on a refresh. */
	old?: (key: string) => Pin[];
	done?: (round: Round) => void;
}): (cursor: string | null, signal: AbortSignal) => Promise<Page<Pin>> {
	return async (cursor, signal) => {
		const first = cursor === null;
		const sources = o.sources(first);
		const byKey = new Map(sources.map((s) => [s.key, s]));
		const queue: Waiting[] = first
			? sources.map((s) => [s.key, null, 0])
			: (JSON.parse(cursor) as Waiting[]).filter(([key]) => byKey.has(key));
		let batch = queue.slice(0, first ? FIRST_ROUND : NEXT_ROUND);

		type Answer = Page<Pin> | ApiError;
		const answers: Answer[] = [];
		let stop: ApiError | null = null;
		let turn = 0;
		const work = async () => {
			while (turn < batch.length) {
				const i = turn++;
				const [key, bookmark] = batch[i];
				try {
					answers[i] = stop ?? (await byKey.get(key)!.load({ cursor: bookmark, signal }));
				} catch (e) {
					const error = toApiError(e);
					answers[i] = error;
					if (FOR_ALL.has(error.kind)) stop = error;
				}
			}
		};
		const ask = async () => {
			await Promise.all(Array.from({ length: AT_ONCE }, work));
			if (signal.aborted) throw new ApiError('cancelled');
		};
		await ask();

		const errors = () => answers.filter((a) => a instanceof ApiError);
		/** Nothing came, and that need not be the fault of these sources. */
		const allFailed = () =>
			batch.length > 0 && errors().length === batch.length && (first || errors().some(isForAll) || !errors().some(isItsOwn));
		// Perhaps only these fail each time. The next ones tell, or nobody would ever get past them.
		if (!first && allFailed() && !errors().some(isForAll)) {
			batch = queue.slice(0, 2 * NEXT_ROUND);
			await ask();
		}
		if (allFailed()) {
			throw errors().find((e) => FOR_ALL.has(e.kind)) ?? errors().find((e) => !FINAL.has(e.kind)) ?? errors()[0];
		}

		const left = queue.slice(batch.length);
		const asked: Round['asked'] = [];
		const lanes = batch.map(([key, bookmark, failures], i) => {
			const answer = answers[i];
			if (answer instanceof ApiError) {
				asked.push({ key, error: answer, pins: [] });
				if (!FINAL.has(answer.kind) && failures + 1 < TRIES) left.push([key, bookmark, failures + 1]);
				return first ? (o.old?.(key) ?? []) : [];
			}
			asked.push({ key, error: null, pins: answer.items });
			if (answer.next !== null && answer.next !== bookmark) left.push([key, answer.next, 0]);
			return answer.items;
		});
		const pins = interleave(lanes);
		o.done?.({ first, pins, asked });
		return { items: pins, next: encode(left) };
	};
}
