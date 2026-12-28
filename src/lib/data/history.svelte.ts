import type { Pin } from '../api/types.ts';
import type { History } from './contracts.ts';
import { save, type Change } from './db.ts';
import { settings, settingsTable } from './settings.svelte.ts';
import { historyTable, withinLimits, type Entry } from './tables.svelte.ts';

const entries = $derived(historyTable.entries.map((e) => ({ pin: e.value, at: e.order })));

/** How often it was cleared. What was removed before that stays removed. */
let clears = $state(0);

function change(next: () => Entry<Pin>[]) {
	return save([settingsTable, historyTable], () => {
		const all: Change = historyTable.change(next());
		return [settings.current.history === 'keep' ? all : { ops: [], apply: all.apply }];
	});
}

export const history: History = {
	get entries() {
		return entries;
	},
	add: (pin) =>
		change(() => {
			const { history: mode, historyDays } = settings.current;
			if (mode === 'off') return historyTable.entries;
			const rest = historyTable.entries.filter((e) => e.key !== pin.id);
			return withinLimits([{ key: pin.id, order: historyTable.nextOrder, value: pin }, ...rest], historyDays);
		}),
	async remove(id) {
		const old = historyTable.get(id);
		const before = clears;
		const result = await change(() => historyTable.entries.filter((e) => e.key !== id));
		const possible = () => clears === before && settings.current.history !== 'off' && !historyTable.get(id);
		const undo = () =>
			change(() => (old && possible() ? withinLimits([...historyTable.entries, old], settings.current.historyDays) : historyTable.entries));
		return { result, undo, possible };
	},
	clear: () =>
		change(() => {
			clears++;
			return [];
		}),
	setMode: (mode) => settings.set({ history: mode })
};
