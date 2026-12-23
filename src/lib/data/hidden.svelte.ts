import type { Hidden } from './contracts.ts';
import { save } from './db.ts';
import { hiddenKey, hiddenTable, type HiddenItem } from './tables.svelte.ts';

const pins = $derived(hiddenTable.entries.flatMap(({ value }) => (value.kind === 'pin' ? [value.pin] : [])));
const people = $derived(hiddenTable.entries.flatMap(({ value }) => (value.kind === 'person' ? [value.person] : [])));

const hide = (key: string, value: HiddenItem) =>
	save([hiddenTable], () => [
		hiddenTable.change([
			{ key, order: hiddenTable.nextOrder, value },
			...hiddenTable.entries.filter((e) => e.key !== key)
		])
	]);

export const hidden: Hidden = {
	get pins() {
		return pins;
	},
	get people() {
		return people;
	},
	hidePin: (pin) => hide(hiddenKey('pin', pin.id), { kind: 'pin', pin }),
	hidePerson: (person) => hide(hiddenKey('person', person.username), { kind: 'person', person }),
	unhide: (kind, key) =>
		save([hiddenTable], () => [
			hiddenTable.change(hiddenTable.entries.filter((e) => e.key !== hiddenKey(kind, key)))
		]),
	allows: (pin) =>
		!hiddenTable.get(hiddenKey('pin', pin.id)) &&
		!(pin.author && hiddenTable.get(hiddenKey('person', pin.author.username)))
};
