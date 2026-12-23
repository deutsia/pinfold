import { settingsTable } from '../data/settings.svelte.ts';
import { allTables } from '../data/tables.svelte.ts';

/** Every table is read once per start of the app, so after the first time this waits for nothing. */
export async function dataReady(): Promise<void> {
	await Promise.allSettled([settingsTable, ...allTables].map((t) => t.load()));
}
