// Memory-only stand-in from W0 so that J3 can build against it. J2 replaces this file.
import type { Searches } from './contracts.ts';

let list = $state.raw<string[]>([]);

export const searches: Searches = {
	get list() {
		return list;
	},
	async add(q) {
		list = [q, ...list.filter((s) => s !== q)].slice(0, 20);
		return { ok: true };
	},
	async remove(q) {
		list = list.filter((s) => s !== q);
		return { ok: true };
	},
	async clear() {
		list = [];
		return { ok: true };
	}
};
