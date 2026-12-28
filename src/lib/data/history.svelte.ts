import type { Pin } from '../api/types.ts';
import type { Emptied, History } from './contracts.ts';
import { save, type Change } from './db.ts';
import type { SaveResult } from './model.ts';
import { historyChange, settings, settingsTable } from './settings.svelte.ts';
import { historyTable, withinLimits, type Entry } from './tables.svelte.ts';

const entries = $derived(historyTable.entries.map((e) => ({ pin: e.value, at: e.order })));

/** Stands for the last time it was cleared. What was removed before that stays removed, unless clearing is undone. */
let lastClear = $state.raw({});

function change(next: () => Entry<Pin>[]) {
	return save([settingsTable, historyTable], () => {
		const all: Change = historyTable.change(next());
		return [settings.current.history === 'keep' ? all : { ops: [], apply: all.apply }];
	});
}

/** Runs something that takes pictures off the list, and can put them and the choice from before back. */
async function emptying(run: () => Promise<SaveResult>): Promise<Emptied> {
	const before = historyTable.entries;
	const clearBefore = lastClear;
	const { history: mode, historyDays } = settings.current;
	const result = await run();
	const now = settings.current;
	const clearAfter = lastClear;
	const possible = () => {
		const { history: mode, historyDays } = settings.current;
		// Turning it on again after a slip brings nothing back by itself, so Undo stays.
		const sameMode = mode === now.history || (now.history === 'off' && mode === 'keep');
		return lastClear === clearAfter && sameMode && historyDays === now.historyDays;
	};
	const undo = () =>
		save([settingsTable, historyTable], () => {
			if (!possible()) return [];
			const lost = before.filter((e) => !historyTable.get(e.key));
			const all = [...historyTable.entries, ...lost].sort((a, b) => b.order - a.order);
			const choice = { history: mode, historyDays };
			const back = historyChange({ ...settings.current, ...choice }, all);
			return [settingsTable.change(choice), back, { ops: [], apply: () => (lastClear = clearBefore) }];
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
		const before = lastClear;
		const result = await change(() => historyTable.entries.filter((e) => e.key !== id));
		const possible = () => lastClear === before && settings.current.history !== 'off' && !historyTable.get(id);
		const undo = () =>
			change(() => (old && possible() ? withinLimits([...historyTable.entries, old], settings.current.historyDays) : historyTable.entries));
		return { result, undo, possible };
	},
	clear: () =>
		emptying(() =>
			change(() => {
				lastClear = {};
				return [];
			})
		),
	keep: (choice) => emptying(() => settings.set(choice)),
	setMode: (mode) => settings.set({ history: mode })
};
