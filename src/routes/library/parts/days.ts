import { date, t, upperFirst } from '$lib/i18n/index.svelte.ts';
import type { HistoryEntry } from '$lib/data/contracts.ts';
import type { Group } from '$lib/ui/index.ts';

export interface Day { key: string; name: string; entries: HistoryEntry[] }

const DAYS = 30;
// By the name, not by getMonth(): the months of a Persian calendar start on other days.
const monthOf = (at: number | Date) => date(at, { month: 'long', year: 'numeric' });

/** Days for the last month, whole months before that. `entries` are newest first. */
export function groupByDay(entries: HistoryEntry[], now = new Date()): Day[] {
	const start = (back: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - back).getTime();
	const [today, yesterday, oldest] = [start(0), start(1), start(DAYS - 1)];
	const groups: Day[] = [];
	for (const e of entries) {
		const at = new Date(e.at);
		let key = `${at.getFullYear()}-${at.getMonth()}-${at.getDate()}`;
		let name = date(at, { weekday: 'long', day: 'numeric', month: 'long' });
		if (e.at >= today) [key, name] = ['today', t('recent.today')];
		else if (e.at >= yesterday) name = t('recent.yesterday');
		else if (e.at < oldest) {
			const month = monthOf(at);
			key = month;
			name = month === monthOf(oldest) ? t('recent.earlier', { month }) : month;
		}
		const last = groups.at(-1);
		if (last?.key === key) last.entries.push(e);
		else groups.push({ key, name, entries: [e] });
	}
	return groups;
}

/** The months of a list that is sorted by date, whichever end comes first. Null is an unknown date. Empty when no date is known. */
export function groupByMonth(dates: (number | null)[]): Group[] {
	const groups: Group[] = [];
	let day: number | null = NaN;
	let name = '';
	for (const at of dates) {
		// Asking for the name is slow, and thousands of pictures share a few days.
		const its = at === null ? null : new Date(at).setHours(0, 0, 0, 0);
		if (its !== day) {
			day = its;
			name = at === null ? t('library.undated') : upperFirst(monthOf(at));
		}
		const last = groups.at(-1);
		if (last?.name === name) last.count++;
		// Pictures without a date can stand in two places, after a backup was restored.
		else groups.push({ key: groups.some((g) => g.key === name) ? `${name} ${groups.length}` : name, name, count: 1 });
	}
	return dates.some((at) => at !== null) ? groups : [];
}
