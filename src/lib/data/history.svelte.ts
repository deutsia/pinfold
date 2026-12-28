import type { Pin } from '../api/types.ts';
import type { History } from './contracts.ts';
import { save, type Change } from './db.ts';
import { settings, settingsTable } from './settings.svelte.ts';
import { historyTable, withinLimits, type Entry } from './tables.svelte.ts';

const entries = $derived(historyTable.entries.map((e) => ({ pin: e.value, at: e.order })));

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
		const result = await change(() => historyTable.entries.filter((e) => e.key !== id));
		// Turned off or looked at again since then: nothing comes back.
		const undo = () =>
			change(() => (old && settings.current.history !== 'off' && !historyTable.get(id) ? [...historyTable.entries, old] : historyTable.entries));
		return { result, undo };
	},
	clear: () => change(() => []),
	setMode: (mode) => settings.set({ history: mode })
};
