// Where each topic goes on. A search always starts with the same pictures, so starting there each time shows nothing new.
//
// While the app runs, a topic goes on with Pinterest's bookmark. That bookmark is different for every visit and would tie
// two visits together, so it is never stored. Only the number of a page is, and the next start walks there anew.
import { toApiError, type Opts, type Page, type Pin } from '../api/index.ts';
import { alsoClear } from '../list/index.ts';

type Load = (o: Opts) => Promise<Page<Pin>>;
interface Place {
	/** The furthest page that was loaded, counted from 1, and the one the last walk ended on. */
	page: number; began: number;
	/** Leads to the page after it. Null when it has to be walked to. */
	cursor: string | null; at: number;
}

/** Pages passed over on a walk, for all topics together and for a single one. Each is a request. */
const WALK_ALL = 16;
const WALK_ONE = 4;
/** After this long a bookmark is dropped, although the app is still running. */
const BOOKMARK_MS = 6 * 60 * 60 * 1000;
/** The connection or the user is the reason. The bookmark may still be good. */
const NOT_THE_BOOKMARK = new Set(['offline', 'timeout', 'route-down', 'route-blocked', 'cancelled', 'refused']);

const places = new Map<string, Place>();
let limit = WALK_ONE;

// Also when an instance is turned on or off: nobody gets a bookmark from the other side.
alsoClear(() => {
	for (const place of places.values()) place.cursor = null;
});

/** Many topics are varied enough without going far into each. */
export function setSources(count: number): void {
	limit = Math.max(1, Math.min(WALK_ONE, Math.floor(WALK_ALL / Math.max(1, count))));
}

/** The page a walk goes to: the one after the last, or, when that is too far, never the same as the time before. */
const nextWalk = ({ page, began }: Place) => (page <= limit ? page + 1 : (began % (limit + 1)) + 1);

/** For the next start of the app: the page each topic then begins with. */
export const nextPages = (keys: string[]): Record<string, number> =>
	Object.fromEntries(keys.flatMap((k) => (places.has(k) ? [[k, nextWalk(places.get(k)!)]] : [])));
export function setPages(pages: Readonly<Record<string, number>>): void {
	for (const [key, n] of Object.entries(pages)) {
		if (!places.has(key)) places.set(key, { page: n - 1, began: n - 1, cursor: null, at: 0 });
	}
}

/** Instances are small and slow, so they are not asked for pages that nobody sees. */
const fromInstance = (cursor: string) => cursor.includes('instance:');

/** What a list knows: the page to load, the one it began with, whether it is past the end and back at the start, the bookmark. */
type Mark = [page: number, first: number, again: boolean, cursor: string | null];

/** `load` with a memory: without a cursor it goes on where this topic was left. */
export function goesOn(key: string, load: Load): Load {
	/** The answer for page n of a list, with the way to the next one. After the end come the pages before the first. */
	function answer(page: Page<Pin>, n: number, first: number, again: boolean): Page<Pin> {
		let next: Mark | null = null;
		if (again ? n + 1 < first && page.next !== null : page.next !== null) next = [n + 1, first, again, page.next];
		else if (!again && first > 1) next = [1, first, true, null];
		return { ...page, next: next && JSON.stringify(next) };
	}
	/** After the last page the next visit begins at the start. */
	function reached(n: number, began: number, cursor: string | null) {
		places.set(key, cursor === null ? { page: 0, began: 0, cursor, at: 0 } : { page: n, began, cursor, at: Date.now() });
	}

	async function begin(o: Opts): Promise<Page<Pin>> {
		const place = places.get(key) ?? { page: 0, began: 0, cursor: null, at: 0 };
		const usable = place.cursor !== null && Math.abs(Date.now() - place.at) < BOOKMARK_MS;
		if (usable) {
			try {
				const page = await load({ ...o, cursor: place.cursor });
				if (page.items.length > 0) {
					const n = place.page + 1;
					reached(n, place.began, page.next);
					return answer(page, n, n, false);
				}
			} catch (e) {
				if (NOT_THE_BOOKMARK.has(toApiError(e).kind)) throw e;
			}
			// Pinterest no longer knows the bookmark.
		}
		const goal = usable ? 1 : nextWalk(place);
		let page = await load({ ...o, cursor: null });
		let n = 1;
		while (n < goal && page.next !== null && !fromInstance(page.next)) {
			const next = await load({ ...o, cursor: page.next }).catch((e) => {
				if (toApiError(e).kind === 'cancelled') throw e;
				return null;
			});
			if (!next || next.items.length === 0) break;
			page = next;
			n++;
		}
		reached(n, n, page.next);
		return answer(page, n, n, false);
	}

	return async (o) => {
		if (!o.cursor) return begin(o);
		const [n, first, again, cursor] = JSON.parse(o.cursor) as Mark;
		const page = await load({ ...o, cursor });
		const place = places.get(key);
		// Another list of the same topic may be further.
		if (!again && (!place || n > place.page)) reached(n, place?.began ?? first, page.next);
		return answer(page, n, first, again);
	};
}
