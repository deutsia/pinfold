import type { Searches } from './contracts.ts';
import { save } from './db.ts';
import { settings, settingsTable } from './settings.svelte.ts';
import { recentTable } from './tables.svelte.ts';

export const SEARCH_LIMIT = 20;
const LONGEST = 200;

const list = $derived(recentTable.entries.map((e) => e.value));
export const searchKey = (q: string) => q.trim().toLowerCase().toWellFormed();

export const searches: Searches = {
	get list() {
		return list;
	},
	/** Does nothing while the setting "keep recent searches" is off. */
	add: (q) =>
		save([settingsTable, recentTable], () => {
			const value = q.trim().slice(0, LONGEST);
			const key = searchKey(value);
			if (!settings.current.recentSearches || key === '') return [];
			const rest = recentTable.entries.filter((e) => e.key !== key);
			return [recentTable.change([{ key, order: recentTable.nextOrder, value }, ...rest].slice(0, SEARCH_LIMIT))];
		}),
	remove: (q) =>
		save([recentTable], () => [recentTable.change(recentTable.entries.filter((e) => e.key !== searchKey(q)))]),
	clear: () => save([recentTable], () => [recentTable.change([])])
};
