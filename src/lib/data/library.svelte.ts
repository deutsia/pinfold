import type { Pin, PinId } from '../api/types.ts';
import type { Library, Undoable } from './contracts.ts';
import { OK, save, type Change } from './db.ts';
import type { Collection, SaveResult } from './model.ts';
import { collectionTable, pinTable, type Entry } from './tables.svelte.ts';

const NAME_LIMIT = 100;

const pins = $derived(pinTable.entries.map((e) => ({ pin: e.value, rank: e.order })));
const collections = $derived(
	collectionTable.entries.map(({ value: c }) =>
		c.pinIds.every((id) => pinTable.get(id)) ? c : { ...c, pinIds: c.pinIds.filter((id) => pinTable.get(id)) }
	)
);

export const hasPicture = (pin: Pin) => pin.image.sizes.some((s) => s.url !== '');

const change = (plan: () => Change[]) => save([pinTable, collectionTable], plan);
const nothingToUndo = async () => OK;

/** Pinfold is from 2026. A smaller rank only says where a picture stands, such as in a backup without dates. */
const FIRST_SAVE = Date.UTC(2026, 0, 1);
/** More time than the ranks of the largest library of version 0.1 take up. */
const MOVED_SPAN = 60_000;
let movedTop = 0;
/** Version 0.1 kept no dates. Its pictures got the ranks from this one down, a millisecond apart. */
export const movedOldPins = (top: number) => void (movedTop = top);

/** When a picture with this rank was saved, or null where nobody knows. */
export function savedAt(rank: number): number | null {
	if (rank < FIRST_SAVE || !Number.isInteger(rank) || (rank <= movedTop && rank > movedTop - MOVED_SPAN)) return null;
	// The pictures of a board get ranks a few seconds ahead, and a wrong clock can be years ahead.
	return Math.min(rank, Date.now());
}

/** The rank for a backup. Half a millisecond on it says that it is no date, because another phone does not know what was moved here. */
export const rankInFile = (rank: number): number => (savedAt(rank) === null && rank >= FIRST_SAVE ? Math.floor(rank) + 0.5 : rank);

/** The table with these pins in it. The first pin of `added` is shown first, and has the rank `first` if there is one. */
export function withPins(added: Pin[], first?: number): Entry<Pin>[] {
	const fresh = new Map<PinId, Pin>();
	const repaired = new Map<PinId, Entry<Pin>>();
	for (const pin of added) {
		const old = pinTable.get(pin.id);
		if (!old) {
			const known = fresh.get(pin.id);
			if (!known || (!hasPicture(known) && hasPicture(pin))) fresh.set(pin.id, pin);
		} else if (!hasPicture(old.value) && hasPicture(pin)) {
			repaired.set(pin.id, { ...old, value: pin });
		}
	}
	const top = first ?? pinTable.nextOrder + fresh.size - 1;
	return [
		...[...fresh.values()].map((value, i) => ({ key: value.id, order: top - i, value })),
		...pinTable.entries.map((e) => repaired.get(e.key) ?? e)
	];
}

function edit(id: string, how: (c: Collection) => Partial<Collection>): Entry<Collection>[] {
	if (!collectionTable.get(id)) throw new Error('no such collection');
	return collectionTable.entries.map((e) =>
		e.key === id ? { ...e, value: { ...e.value, ...how(e.value), updatedAt: Date.now() } } : e
	);
}

const cleanName = (name: string) => name.trim().slice(0, NAME_LIMIT).toWellFormed();
const without = (ids: PinId[], gone: Set<PinId>) => ids.filter((id) => !gone.has(id));

/** Puts removed ids back where they were, leaving changes made since then in place. */
export function putBack(now: PinId[], before: PinId[], gone: Set<PinId>): PinId[] {
	const present = new Set(now);
	/** What returns behind each id that is still there. */
	const behind = new Map<PinId, PinId[]>();
	/** What stood before all of those. */
	const start: PinId[] = [];
	let next: PinId | undefined;
	let last = start;
	for (const id of new Set(before)) {
		if (present.has(id)) {
			next ??= id;
			behind.set(id, (last = []));
		} else if (gone.has(id)) last.push(id);
	}
	const result = now.flatMap((id) => [...(id === next ? start : []), id, ...(behind.get(id) ?? [])]);
	return next === undefined ? [...result, ...start] : result;
}

/** Runs the removal and, if it worked, offers the way back. */
async function undoable(remove: () => Change[], restore: () => Change[]): Promise<Undoable> {
	const result = await change(remove);
	return { result, undo: result.ok ? () => change(restore) : nothingToUndo };
}

async function create(name: string, added: Pin[], more: () => Partial<Collection> = () => ({})) {
	const id = crypto.randomUUID();
	const result = await change(() => {
		const clean = cleanName(name);
		if (clean === '') throw new Error('a collection needs a name');
		const now = Date.now();
		const value = { id, name: clean, pinIds: [...new Set(added.map((p) => p.id))], createdAt: now, updatedAt: now, ...more() };
		return [
			pinTable.change(withPins(added)),
			collectionTable.change([{ key: id, order: collectionTable.nextOrder, value }, ...collectionTable.entries])
		];
	});
	return { result, id };
}

export const library: Library = {
	get ready() {
		return pinTable.loaded && collectionTable.loaded;
	},
	get pins() {
		return pins;
	},
	get collections() {
		return collections;
	},
	isSaved: (id) => pinTable.get(id) !== undefined,
	get: (id) => pinTable.get(id)?.value ?? null,
	inCollections: (id) => collections.filter((c) => c.pinIds.includes(id)),

	save: (pin, collectionId): Promise<SaveResult> =>
		change(() => {
			const changes = [pinTable.change(withPins([pin]))];
			if (collectionId !== undefined && !collectionTable.get(collectionId)?.value.pinIds.includes(pin.id)) {
				changes.push(collectionTable.change(edit(collectionId, (c) => ({ pinIds: [pin.id, ...c.pinIds] }))));
			}
			return changes;
		}),

	remove(ids) {
		const gone = new Set(ids);
		let pins: Entry<Pin>[] = [];
		let members: Collection[] = [];
		return undoable(
			() => {
				pins = pinTable.entries.filter((e) => gone.has(e.key));
				members = collectionTable.entries.map((e) => e.value).filter((c) => c.pinIds.some((id) => gone.has(id)));
				const changed = new Set(members.map((c) => c.id));
				const left = collectionTable.entries.map((e) =>
					changed.has(e.key) ? { ...e, value: { ...e.value, pinIds: without(e.value.pinIds, gone), updatedAt: Date.now() } } : e
				);
				return [pinTable.change(pinTable.entries.filter((e) => !gone.has(e.key))), collectionTable.change(left)];
			},
			() => {
				const back = collectionTable.entries.map((e) => {
					const before = members.find((c) => c.id === e.key);
					return before ? { ...e, value: { ...e.value, pinIds: putBack(e.value.pinIds, before.pinIds, gone) } } : e;
				});
				const missing = pins.filter((e) => !pinTable.get(e.key));
				return [pinTable.change([...pinTable.entries, ...missing]), collectionTable.change(back)];
			}
		);
	},

	createCollection: (name, added = []) => create(name, added),

	createForBoard: (name, { id, total }) =>
		create(name, [], () => ({ board: { id, total, read: 0, out: 0, cursor: null, done: false, top: pinTable.nextOrder + total } })),

	fillFromBoard: (id, added, board) =>
		change(() => {
			const old = collectionTable.get(id);
			if (!old) return [];
			const pinIds = [...new Set([...old.value.pinIds, ...added.map((p) => p.id)])];
			return [
				pinTable.change(withPins(added, board.top - (old.value.board?.read ?? 0))),
				collectionTable.change(collectionTable.entries.map((e) => (e === old ? { ...e, value: { ...e.value, pinIds, board } } : e)))
			];
		}),

	addToCollection(id, added, from) {
		const gone = new Set(added.map((p) => p.id));
		let fresh = new Set<PinId>();
		let before: PinId[] = [];
		/** The collections with other pins in `id` and in `from`. */
		const swap = (into: (ids: PinId[]) => PinId[], out: (ids: PinId[]) => PinId[]) =>
			collectionTable.change(
				collectionTable.entries.map((e) => {
					const how = e.key === id ? into : e.key === from ? out : null;
					return how ? { ...e, value: { ...e.value, pinIds: how(e.value.pinIds), updatedAt: Date.now() } } : e;
				})
			);
		return undoable(
			() => {
				const there = collectionTable.get(id);
				if (!there) throw new Error('no such collection');
				fresh = new Set(without([...gone], new Set(there.value.pinIds)));
				before = collectionTable.get(from ?? '')?.value.pinIds ?? [];
				return [pinTable.change(withPins(added)), swap((ids) => [...fresh, ...ids], (ids) => without(ids, gone))];
			},
			() => {
				// Pins removed from the library since then stay removed.
				const back = new Set([...gone].filter((p) => pinTable.get(p)));
				return [swap((ids) => without(ids, fresh), (ids) => putBack(ids, before, back))];
			}
		);
	},

	renameCollection: (id, name) =>
		change(() => {
			const clean = cleanName(name);
			if (clean === '') throw new Error('a collection needs a name');
			return [collectionTable.change(edit(id, () => ({ name: clean })))];
		}),

	deleteCollection(id, unsave = false) {
		let old: Entry<Collection> | undefined;
		let pins: Entry<Pin>[] = [];
		return undoable(
			() => {
				old = collectionTable.get(id);
				const left = collectionTable.entries.filter((e) => e !== old);
				const kept = new Set(left.flatMap((e) => e.value.pinIds));
				const gone = new Set(unsave ? old?.value.pinIds.filter((p) => !kept.has(p)) : []);
				pins = pinTable.entries.filter((e) => gone.has(e.key));
				return [pinTable.change(pinTable.entries.filter((e) => !gone.has(e.key))), collectionTable.change(left)];
			},
			() => {
				const missing = pins.filter((e) => !pinTable.get(e.key));
				return [
					pinTable.change([...pinTable.entries, ...missing]),
					collectionTable.change(old && !collectionTable.get(id) ? [...collectionTable.entries, old] : collectionTable.entries)
				];
			}
		);
	},

	removeFromCollection(id, pinIds) {
		const gone = new Set(pinIds);
		let before: PinId[] = [];
		return undoable(
			() => {
				before = collectionTable.get(id)?.value.pinIds ?? [];
				return [collectionTable.change(edit(id, (c) => ({ pinIds: without(c.pinIds, gone) })))];
			},
			() => {
				// Pins removed from the library since then stay removed.
				const back = new Set(pinIds.filter((p) => pinTable.get(p)));
				return collectionTable.get(id)
					? [collectionTable.change(edit(id, (c) => ({ pinIds: putBack(c.pinIds, before, back) })))]
					: [];
			}
		);
	}
};
