import type { Pin } from '$lib/api/types.ts';
import { library } from '$lib/data/library.svelte.ts';
import type { Collection } from '$lib/data/model.ts';
import { fixedList, type PagedList, type PagedListExtras } from '$lib/list/index.ts';

/** The page of every saved pin. */
export const ALL = 'all';
// Pages under /library. A collection from a file may carry any id, also one of these words.
const TAKEN = new Set([ALL, 'recent', 'search']);

export const collectionHref = (id: string) => `/library/${TAKEN.has(id) ? `~${id}` : id}`;
export const collectionId = (param: string) => param.replace(/^~/, '');

export const number = (n: number) => n.toLocaleString('en');
export const pinCount = (n: number) => (n === 0 ? 'No pins' : n === 1 ? '1 pin' : `${number(n)} pins`);

export const pinsOf = (c: Collection): Pin[] => c.pinIds.map((id) => library.get(id)).filter((p) => p !== null);
export const covers = (pins: Pin[]) => pins.slice(0, 3).map((p) => ({ image: p.image, color: p.color }));

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** What is wrong with a name for a collection, or null. */
export function nameProblem(name: string, own?: string): string | null {
	if (name.trim() === '') return 'Give the collection a name.';
	return library.collections.some((c) => c.id !== own && same(c.name, name))
		? 'There is already a collection with this name.'
		: null;
}

/** "Kitchen", or "Kitchen 2" when there is a Kitchen already. */
export function freeName(name: string): string {
	for (let n = 1; ; n++) {
		const tail = n === 1 ? '' : ` ${n}`;
		const wanted = name.slice(0, 100 - tail.length).toWellFormed() + tail;
		if (!library.collections.some((c) => same(c.name, wanted))) return wanted;
	}
}

/** Tells the entries of the session history apart, so that going back finds the old position. */
export const screenKey = () => `${location.pathname}#${(history.state as Record<string, unknown> | null)?.['sveltekit:history'] ?? ''}`;

/** A list from the phone that also remembers where it was scrolled to. The pins are not kept twice. */
export function savedList(read: () => Pin[]): PagedList<Pin> & Partial<PagedListExtras<Pin>> {
	const list = fixedList(read);
	return {
		get items() { return list.items; },
		phase: 'end', error: null, moreError: null, hiddenCount: 0,
		start: list.start, more: list.more, retry: list.retry, refresh: list.refresh, dispose: list.dispose,
		snapshot: (scrollTop, topId) => ({ items: [], cursor: null, scrollTop, topId })
	};
}

const plain = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const words = new WeakMap<Pin, string>();

function wordsOf(pin: Pin): string {
	let text = words.get(pin);
	if (text === undefined) {
		const { title, description, alt, author, board, tags } = pin;
		text = plain([title, description, alt, author?.name, author?.username, board?.name, ...tags].join('\n'));
		words.set(pin, text);
	}
	return text;
}

/** Everything saved that has all the words, wherever they stand. Runs on the phone only. */
export function searchLibrary(query: string): { collections: Collection[]; pins: Pin[] } {
	const wanted = plain(query).split(/\s+/).filter((w) => w !== '');
	if (wanted.length === 0) return { collections: [], pins: [] };
	const fits = (text: string) => wanted.every((w) => text.includes(w));
	return {
		collections: library.collections.filter((c) => fits(plain(c.name))),
		pins: library.pins.map((s) => s.pin).filter((p) => fits(wordsOf(p)))
	};
}
