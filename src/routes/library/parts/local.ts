import { plain as forStorage, t } from '$lib/i18n/index.svelte.ts';
import type { Pin, PinId } from '$lib/api/types.ts';
import { library, savedAt } from '$lib/data/library.svelte.ts';
import type { Collection } from '$lib/data/model.ts';
import { fixedList, NONE_LEFT_OUT, type PagedList, type PagedListExtras } from '$lib/list/index.ts';
import type { Group } from '$lib/ui/index.ts';
import { groupByMonth } from './days.ts';

/** The page of every saved pin. */
export const ALL = 'all';
// Pages under /library. A collection from a file may carry any id, also one of these words.
const TAKEN = new Set([ALL, 'recent', 'search']);

export const collectionHref = (id: string) => `/library/${TAKEN.has(id) ? `~${id}` : id}`;
export const collectionId = (param: string) => param.replace(/^~/, '');

export const pinCount = (n: number) => (n === 0 ? t('count.noPins') : t('count.pins', { count: n }));

export const pinsOf = (c: Collection): Pin[] => c.pinIds.map((id) => library.get(id)).filter((p) => p !== null);
export const covers = (pins: Pin[]) => pins.slice(0, 3).map((p) => ({ image: p.image, color: p.color }));

/** Saved pictures that are in no collection. */
export function looseIds(): Set<PinId> {
	const inside = new Set(library.collections.flatMap((c) => c.pinIds));
	return new Set(library.pins.map((s) => s.pin.id).filter((id) => !inside.has(id)));
}

/** So few are looked through faster without headings, which would leave half of the rows empty. */
const FEW = 20;

/** The months these pictures were saved in, in the same order. None for a few pictures. */
export function monthsOf(pins: Pin[]): Group[] {
	if (pins.length < FEW) return [];
	const ranks = new Map(library.pins.map((s) => [s.pin.id, s.rank]));
	return groupByMonth(pins.map((p) => savedAt(ranks.get(p.id) ?? 0)));
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** What is wrong with a name for a collection, or null. */
export function nameProblem(name: string, own?: string): string | null {
	if (name.trim() === '') return t('library.nameMissing');
	return library.collections.some((c) => c.id !== own && same(c.name, name))
		? t('library.nameTaken')
		: null;
}

/** "Kitchen", or "Kitchen 2" when there is a Kitchen already. */
export function freeName(name: string): string {
	const numbered = (name: string, number: number) => (number === 1 ? name : forStorage(t('library.nameNumbered', { name, number })));
	for (let n = 1; ; n++) {
		const wanted = numbered(name.slice(0, 100 - numbered('', n).length).toWellFormed(), n);
		if (!library.collections.some((c) => same(c.name, wanted))) return wanted;
	}
}

/** A list from the phone that also remembers where it was scrolled to. The pins are not kept twice. */
export function savedList(read: () => Pin[]): PagedList<Pin> & Partial<PagedListExtras<Pin>> {
	const list = fixedList(read);
	return {
		get items() { return list.items; },
		phase: 'end', error: null, moreError: null, leftOut: NONE_LEFT_OUT,
		start: list.start, more: list.more, retry: list.retry, goOn: list.goOn, refresh: list.refresh, dispose: list.dispose,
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
