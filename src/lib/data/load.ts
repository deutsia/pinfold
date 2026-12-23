import { Store } from '../native/index.ts';
import { attempt, commit, serial } from './db.ts';
import type { SaveResult } from './model.ts';
import { settings, settingsTable } from './settings.svelte.ts';
import { allTables, historyTable, recentTable, withinLimits } from './tables.svelte.ts';

/** Applies the history and search choices to what is on disk. A failure here is no reason to stop. */
async function tidy() {
	const { history, historyDays, recentSearches } = settings.current;
	if (settingsTable.historyDeclined) {
		if (historyTable.entries.length > 0) await Store.clear({ ns: ['history'] });
		historyTable.change([]).apply();
	} else if (history === 'keep') {
		await commit([historyTable.change(withinLimits(historyTable.entries, historyDays))]);
	}
	if (!recentSearches && recentTable.entries.length > 0) await commit([recentTable.change([])]);
}

/**
 * Fills every store. Call it after migrate() and before the first screen.
 * On failure nothing is overwritten; calling it again tries again.
 */
export function loadData(): Promise<SaveResult> {
	return serial(async () => {
		const result = await attempt(async () => {
			await Promise.all([settingsTable, ...allTables].map((t) => t.load()));
		});
		if (result.ok) await attempt(tidy);
		return result;
	});
}
