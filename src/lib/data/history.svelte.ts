// Memory-only stand-in from W0 so that J3 can build against it. J2 replaces this file.
import type { History, HistoryEntry } from './contracts.ts';
import type { HistoryMode } from './model.ts';

let entries = $state.raw<HistoryEntry[]>([]);
let mode: HistoryMode = 'off';

export const history: History = {
	get entries() {
		return entries;
	},
	async add(pin) {
		if (mode !== 'off') entries = [{ pin, at: Date.now() }, ...entries.filter((e) => e.pin.id !== pin.id)];
		return { ok: true };
	},
	async remove(id) {
		entries = entries.filter((e) => e.pin.id !== id);
		return { ok: true };
	},
	async clear() {
		entries = [];
		return { ok: true };
	},
	async setMode(next) {
		mode = next;
		if (mode === 'off') entries = [];
		return { ok: true };
	}
};
