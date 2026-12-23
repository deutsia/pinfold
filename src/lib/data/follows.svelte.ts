// Memory-only stand-in from W0 so that J3 can build against it. J2 replaces this file.
import type { Follows } from './contracts.ts';
import type { Follow } from './model.ts';

let list = $state.raw<Follow[]>([]);

export const follows: Follows = {
	get list() {
		return list;
	},
	isFollowed: (key) => list.some((f) => f.key === key),
	async toggle(follow) {
		list = follows.isFollowed(follow.key) ? list.filter((f) => f.key !== follow.key) : [...list, follow];
		return { ok: true };
	},
	async replaceAll(next) {
		list = [...next];
		return { ok: true };
	}
};
