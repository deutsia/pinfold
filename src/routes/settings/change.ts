// Changes that concern the phone as well as the store. The phone comes first: a setting is only shown as on when it is.
import { t } from '$lib/i18n/index.svelte.ts';
import { sendCache } from '$lib/app/native-settings.ts';
import { history } from '$lib/data/history.svelte.ts';
import type { HistoryMode, SaveResult, Settings } from '$lib/data/model.ts';
import { searches } from '$lib/data/searches.svelte.ts';
import { settings } from '$lib/data/settings.svelte.ts';
import { HISTORY_LIMIT } from '$lib/data/tables.svelte.ts';
import { codeOf, Device } from '$lib/native/index.ts';
import { offerUndo, toast } from '$lib/ui/index.ts';

const notChanged = (full: boolean) => t(full ? 'fail.notChangedFull' : 'fail.notChanged');

function told(r: SaveResult): boolean {
	if (!r.ok) toast(notChanged(r.reason === 'full'));
	return r.ok;
}

/** Stores a setting and says so when that fails. The screen shows only what was stored. */
export async function change(patch: Partial<Settings>): Promise<boolean> {
	return told(await settings.set(patch));
}

async function changeWithPhone(patch: Partial<Settings>, apply: (s: Settings) => Promise<unknown>): Promise<boolean> {
	const before = settings.current;
	try {
		await apply({ ...before, ...patch });
	} catch (e) {
		toast(notChanged(codeOf(e) === 'STORAGE_FULL'));
		return false;
	}
	if (await change(patch)) return true;
	await apply(before).catch(() => {});
	return false;
}

export const changeCache = (clearCacheOnStart: boolean) => changeWithPhone({ clearCacheOnStart }, () => sendCache(clearCacheOnStart));

export const changeWindow = (patch: Partial<Pick<Settings, 'hideInRecents' | 'blockScreenshots'>>) =>
	changeWithPhone(patch, ({ hideInRecents, blockScreenshots }) => Device.setWindowPrivacy({ hideInRecents, blockScreenshots }));

/** Android asks for the screen lock, for switching off as well. */
export async function changeAppLock(wanted: boolean): Promise<boolean> {
	let enabled: boolean;
	try {
		({ enabled } = await Device.setAppLock({ enabled: wanted }));
	} catch (e) {
		toast(codeOf(e) === 'NOT_SUPPORTED' ? t('privacy.lockNeedsScreen') : notChanged(false));
		return false;
	}
	const kept = enabled === settings.current.appLock || (await change({ appLock: enabled }));
	return kept && enabled === wanted;
}

export type Keep = 'session' | '7' | '30' | '0';
export const keepOptions = (): { value: Keep; label: string }[] => [
	{ value: 'session', label: t('privacy.untilClosed') },
	{ value: '7', label: t('privacy.days', { count: 7 }) },
	{ value: '30', label: t('privacy.days', { count: 30 }) },
	{ value: '0', label: t('recent.last', { count: HISTORY_LIMIT }) }
];
export const keepOf = (s: Settings): Keep => (s.history === 'session' ? 'session' : (String(s.historyDays) as Keep));
export function keepPatch(keep: Keep): { history: HistoryMode; historyDays?: 7 | 30 | 0 } {
	return keep === 'session' ? { history: 'session' } : { history: 'keep', historyDays: Number(keep) as 7 | 30 | 0 };
}

/** What Recently viewed keeps. Undo brings back what this takes off the list. */
export async function keepViewed(choice: ReturnType<typeof keepPatch>): Promise<void> {
	const { result, undo, possible, gone } = await history.keep(choice);
	if (!told(result) || gone === 0) return;
	const text = choice.history === 'off' ? t('recent.turnedOff') : t('recent.removed', { count: gone });
	offerUndo('keep-viewed', [gone], String, undo, { say: () => ({ text }), still: possible });
}

export async function clearViewed(): Promise<void> {
	const { result, undo, possible, gone } = await history.clear();
	if (!result.ok) return void toast(t('fail.notCleared'));
	offerUndo('keep-viewed', [gone], String, undo, { say: () => ({ text: t('recent.cleared') }), still: possible });
}

export async function keepSearches(recentSearches: boolean): Promise<void> {
	const old = searches.list;
	if (!(await change({ recentSearches })) || recentSearches || old.length === 0) return;
	const undo = async () => {
		let r = await settings.set({ recentSearches: true });
		for (const q of old.toReversed()) if (r.ok) r = await searches.add(q);
		return r;
	};
	offerUndo('searches', [old], String, undo, { say: () => ({ text: t('search.cleared') }), still: () => !settings.current.recentSearches });
}
