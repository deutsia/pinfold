import type { PersonRef, Pin } from '../api/types.ts';
import type { Ns, Op } from '../native/index.ts';
import { readAll, type Change } from './db.ts';
import type { Collection, Follow } from './model.ts';

/** Shown in descending `order`. */
export interface Entry<T> { readonly key: string; readonly order: number; readonly value: T }

export const putOp = <T>(ns: Ns, e: Entry<T>): Op => ({
	ns,
	k: e.key,
	v: JSON.stringify({ order: e.order, value: e.value })
});

/** One namespace of the store, held in memory. */
export class Table<T> {
	#state = $state.raw<{ loaded: boolean; entries: Entry<T>[]; byKey: Map<string, Entry<T>> }>({
		loaded: false,
		entries: [],
		byKey: new Map()
	});
	#loading: Promise<void> | null = null;

	readonly ns: Ns;
	readonly #fits: (value: T, key: string) => boolean;

	constructor(ns: Ns, fits: (value: T, key: string) => boolean) {
		this.ns = ns;
		this.#fits = fits;
	}

	get loaded() {
		return this.#state.loaded;
	}
	get entries() {
		return this.#state.entries;
	}
	get(key: string): Entry<T> | undefined {
		return this.#state.byKey.get(key);
	}
	/** An order above everything here, normally the present time. */
	get nextOrder() {
		return Math.max(Date.now(), Math.floor(this.entries[0]?.order ?? 0) + 1);
	}

	/** Reads once. A failed read is tried again by the next caller. */
	load(): Promise<void> {
		this.#loading ??= this.#read().catch((e: unknown) => {
			this.#loading = null;
			throw e;
		});
		return this.#loading;
	}
	reload(): Promise<void> {
		this.#loading = null;
		return this.load();
	}

	async #read() {
		const entries: Entry<T>[] = [];
		for (const { k, v } of await readAll(this.ns)) {
			const e = this.#decode(k, v);
			if (e) entries.push(e);
		}
		this.#set(entries);
	}

	// A row that cannot be read is left alone on disk and not shown.
	#decode(key: string, text: string): Entry<T> | null {
		try {
			const { order, value } = JSON.parse(text) as { order: unknown; value: T };
			return typeof order === 'number' && this.#fits(value, key) ? { key, order, value } : null;
		} catch {
			return null;
		}
	}

	#set(entries: Entry<T>[]) {
		const sorted = entries.toSorted((a, b) => b.order - a.order || (a.key < b.key ? -1 : 1));
		this.#state = { loaded: true, entries: sorted, byKey: new Map(sorted.map((e) => [e.key, e])) };
	}

	/** Entries that are the same object as before are not written again. */
	change(next: Entry<T>[]): Change {
		const keep = new Set(next.map((e) => e.key));
		return {
			ops: [
				...next.filter((e) => this.get(e.key) !== e).map((e) => putOp(this.ns, e)),
				...this.entries.filter((e) => !keep.has(e.key)).map((e) => ({ ns: this.ns, k: e.key, v: null }))
			],
			apply: () => this.#set(next)
		};
	}
}

export type HiddenItem = { kind: 'pin'; pin: Pin } | { kind: 'person'; person: PersonRef };
export const hiddenKey = (kind: HiddenItem['kind'], key: string) =>
	`${kind}:${kind === 'person' ? key.toLowerCase() : key}`;

const isPin = (p: Pin, key: string) => p.id === key && p.image.sizes.length > 0;

export const pinTable = new Table<Pin>('pin', isPin);
export const collectionTable = new Table<Collection>(
	'collection',
	(c, key) => c.id === key && typeof c.name === 'string' && Array.isArray(c.pinIds)
);
export const followTable = new Table<Follow>('follow', (f, key) => f.key === key);
export const hiddenTable = new Table<HiddenItem>('hidden', (h) =>
	h.kind === 'pin' ? isPin(h.pin, h.pin.id) : typeof h.person.username === 'string'
);
/** `order` is the time of viewing. */
export const historyTable = new Table<Pin>('history', isPin);
export const recentTable = new Table<string>('recent', (q) => typeof q === 'string');

export const allTables = [pinTable, collectionTable, followTable, hiddenTable, historyTable, recentTable];

export const HISTORY_LIMIT = 1000;

export function withinLimits(entries: Entry<Pin>[], days: number): Entry<Pin>[] {
	const oldest = days === 0 ? -Infinity : Date.now() - days * 86_400_000;
	return entries.filter((e) => e.order >= oldest).slice(0, HISTORY_LIMIT);
}
