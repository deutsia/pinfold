import { date, t } from '$lib/i18n/index.svelte.ts';
import type { HistoryEntry } from '$lib/data/contracts.ts';

export interface Day { key: string; name: string; entries: HistoryEntry[] }

const DAYS = 30;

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
			key = `${at.getFullYear()}-${at.getMonth()}`;
			const edge = new Date(oldest);
			const split = at.getMonth() === edge.getMonth() && at.getFullYear() === edge.getFullYear();
			const month = date(at, { month: 'long', year: 'numeric' });
			name = split ? t('recent.earlier', { month }) : month;
		}
		const last = groups.at(-1);
		if (last?.key === key) last.entries.push(e);
		else groups.push({ key, name, entries: [e] });
	}
	return groups;
}
