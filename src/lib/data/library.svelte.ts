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

/** The table with these pins in it. The first pin of `added` is shown first. */
export function withPins(added: Pin[]): Entry<Pin>[] {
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
	const top = pinTable.nextOrder + fresh.size - 1;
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
	const result = [...now];
	const present = new Set(now);
	before.forEach((id, i) => {
		if (!gone.has(id) || present.has(id)) return;
		const previous = before.slice(0, i).findLast((p) => present.has(p));
		const next = before.slice(i + 1).find((p) => present.has(p));
		const at = previous ? result.indexOf(previous) + 1 : next ? result.indexOf(next) : result.length;
		result.splice(at, 0, id);
		present.add(id);
	});
	return result;
}

/** Runs the removal and, if it worked, offers the way back. */
async function undoable(remove: () => Change[], restore: () => Change[]): Promise<Undoable> {
	const result = await change(remove);
	return { result, undo: result.ok ? () => change(restore) : nothingToUndo };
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

	async createCollection(name, added = []) {
		const id = crypto.randomUUID();
		const result = await change(() => {
			const clean = cleanName(name);
			if (clean === '') throw new Error('a collection needs a name');
			const now = Date.now();
			const value = { id, name: clean, pinIds: [...new Set(added.map((p) => p.id))], createdAt: now, updatedAt: now };
			return [
				pinTable.change(withPins(added)),
				collectionTable.change([{ key: id, order: collectionTable.nextOrder, value }, ...collectionTable.entries])
			];
		});
		return { result, id };
	},

	renameCollection: (id, name) =>
		change(() => {
			const clean = cleanName(name);
			if (clean === '') throw new Error('a collection needs a name');
			return [collectionTable.change(edit(id, () => ({ name: clean })))];
		}),

	deleteCollection(id) {
		let old: Entry<Collection> | undefined;
		return undoable(
			() => {
				old = collectionTable.get(id);
				return [collectionTable.change(collectionTable.entries.filter((e) => e.key !== id))];
			},
			() => (old && !collectionTable.get(id) ? [collectionTable.change([...collectionTable.entries, old])] : [])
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
