// Memory-only stand-in from W0 so that J3 can build against it. J2 replaces this file.
import type { Pin, PinId } from '../api/types.ts';
import type { Library } from './contracts.ts';
import type { Collection, SavedPin, SaveResult } from './model.ts';

let pins = $state.raw<SavedPin[]>([]);
let collections = $state.raw<Collection[]>([]);
const ok: SaveResult = { ok: true };

function change(next: { pins?: SavedPin[]; collections?: Collection[] }) {
	const before = { pins, collections };
	pins = next.pins ?? pins;
	collections = next.collections ?? collections;
	return {
		result: ok,
		undo: async () => {
			({ pins, collections } = before);
			return ok;
		}
	};
}

function withPins(added: Pin[]): SavedPin[] {
	const fresh = added.filter((p, i) => !library.isSaved(p.id) && added.findIndex((q) => q.id === p.id) === i);
	return [...fresh.map((pin) => ({ pin, rank: Date.now() })), ...pins];
}

const without = (c: Collection, ids: PinId[]): Collection => ({
	...c,
	pinIds: c.pinIds.filter((id) => !ids.includes(id)),
	updatedAt: Date.now()
});

export const library: Library = {
	get ready() {
		return true;
	},
	get pins() {
		return pins;
	},
	get collections() {
		return collections;
	},
	isSaved: (id) => pins.some((s) => s.pin.id === id),
	get: (id) => pins.find((s) => s.pin.id === id)?.pin ?? null,
	inCollections: (id) => collections.filter((c) => c.pinIds.includes(id)),
	async save(pin, collectionId) {
		return change({
			pins: withPins([pin]),
			collections: collections.map((c) =>
				c.id === collectionId ? { ...without(c, [pin.id]), pinIds: [...new Set([...c.pinIds, pin.id])] } : c
			)
		}).result;
	},
	async remove(id) {
		return change({
			pins: pins.filter((s) => s.pin.id !== id),
			collections: collections.map((c) => (c.pinIds.includes(id) ? without(c, [id]) : c))
		});
	},
	async createCollection(name, added = []) {
		const id = crypto.randomUUID();
		const now = Date.now();
		const pinIds = [...new Set(added.map((p) => p.id))];
		const { result } = change({
			pins: withPins(added),
			collections: [...collections, { id, name, pinIds, createdAt: now, updatedAt: now }]
		});
		return { result, id };
	},
	async renameCollection(id, name) {
		return change({ collections: collections.map((c) => (c.id === id ? { ...c, name, updatedAt: Date.now() } : c)) })
			.result;
	},
	deleteCollection: async (id) => change({ collections: collections.filter((c) => c.id !== id) }),
	removeFromCollection: async (id, pinIds) =>
		change({ collections: collections.map((c) => (c.id === id ? without(c, pinIds) : c)) })
};
