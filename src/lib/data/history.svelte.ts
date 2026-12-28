import type { Pin } from '../api/types.ts';
import type { Emptied, History } from './contracts.ts';
import { save, type Change } from './db.ts';
import type { SaveResult } from './model.ts';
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

/** Runs something that takes pictures off the list, and can put them and the choice from before back. */
async function emptying(run: () => Promise<SaveResult>): Promise<Emptied> {
	const before = historyTable.entries;
	const { history: mode, historyDays } = settings.current;
	const result = await run();
	const now = settings.current;
	const cleared = clears;
	const possible = () => clears === cleared && settings.current.history === now.history && settings.current.historyDays === now.historyDays;
	const undo = () =>
		save([settingsTable, historyTable], () => {
			if (!possible()) return [];
			const lost = before.filter((e) => !historyTable.get(e.key));
			const all = [...historyTable.entries, ...lost].sort((a, b) => b.order - a.order);
			const back = historyTable.change(withinLimits(all, historyDays));
			return [settingsTable.change({ history: mode, historyDays }), mode === 'keep' ? back : { ops: [], apply: back.apply }];
		});
	return { result, undo, possible, gone: before.length - historyTable.entries.length };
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
		emptying(() =>
			change(() => {
				clears++;
				return [];
			})
		),
	keep: (choice) => emptying(() => settings.set(choice)),
	setMode: (mode) => settings.set({ history: mode })
};
