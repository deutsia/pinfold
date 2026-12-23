// Memory-only stand-in from W0 so that J3 can build against it. J2 replaces this file.
import type { PersonRef, Pin } from '../api/types.ts';
import type { Hidden } from './contracts.ts';

let pins = $state.raw<Pin[]>([]);
let people = $state.raw<PersonRef[]>([]);

export const hidden: Hidden = {
	get pins() {
		return pins;
	},
	get people() {
		return people;
	},
	async hidePin(pin) {
		pins = [pin, ...pins.filter((p) => p.id !== pin.id)];
		return { ok: true };
	},
	async hidePerson(person) {
		people = [person, ...people.filter((p) => p.username !== person.username)];
		return { ok: true };
	},
	async unhide(kind, key) {
		if (kind === 'pin') pins = pins.filter((p) => p.id !== key);
		else people = people.filter((p) => p.username !== key);
		return { ok: true };
	},
	allows: (pin) =>
		!pins.some((p) => p.id === pin.id) && !people.some((p) => p.username === pin.author?.username)
};
