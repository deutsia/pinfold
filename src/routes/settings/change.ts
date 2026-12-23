// Changes that concern the phone as well as the store. The phone comes first: a setting is only shown as on when it is.
import type { HistoryMode, SaveResult, Settings } from '$lib/data/model.ts';
import { settings } from '$lib/data/settings.svelte.ts';
import { codeOf, Device, Router } from '$lib/native/index.ts';
import { toast } from '$lib/ui/index.ts';

const NOT_CHANGED = 'Not changed. The phone could not store it.';
const FULL = "Not changed. The phone's storage is full.";

function told(r: SaveResult): boolean {
	if (!r.ok) toast(r.reason === 'full' ? FULL : NOT_CHANGED);
	return r.ok;
}

/** Stores a setting and says so when that fails. The screen shows only what was stored. */
export async function change(patch: Partial<Settings>): Promise<boolean> {
	return told(await settings.set(patch));
}

/** Loaded pictures show what was looked at, so without a history they go at each start, unless the user turned that off. */
export const clearsOnStart = (s: Pick<Settings, 'history' | 'clearCacheOnStart'>) => s.history !== 'keep' && s.clearCacheOnStart;

export const MB = 1024 * 1024;

async function changeWithPhone(patch: Partial<Settings>, apply: (s: Settings) => Promise<unknown>): Promise<boolean> {
	const before = settings.current;
	try {
		await apply({ ...before, ...patch });
	} catch (e) {
		toast(codeOf(e) === 'STORAGE_FULL' ? FULL : NOT_CHANGED);
		return false;
	}
	if (await change(patch)) return true;
	await apply(before).catch(() => {});
	return false;
}

export const changeCache = (patch: Partial<Pick<Settings, 'cacheMb' | 'clearCacheOnStart' | 'history' | 'historyDays'>>) =>
	changeWithPhone(patch, (s) => Router.setCache({ maxBytes: s.cacheMb * MB, clearOnStart: clearsOnStart(s) }));

export const changeWindow = (patch: Partial<Pick<Settings, 'hideInRecents' | 'blockScreenshots'>>) =>
	changeWithPhone(patch, ({ hideInRecents, blockScreenshots }) => Device.setWindowPrivacy({ hideInRecents, blockScreenshots }));

/** Android asks for the screen lock, for switching off as well. */
export async function changeAppLock(wanted: boolean): Promise<boolean> {
	let enabled: boolean;
	try {
		({ enabled } = await Device.setAppLock({ enabled: wanted }));
	} catch (e) {
		toast(codeOf(e) === 'NOT_SUPPORTED' ? 'First set a screen lock in the settings of Android.' : NOT_CHANGED);
		return false;
	}
	const kept = enabled === settings.current.appLock || (await change({ appLock: enabled }));
	return kept && enabled === wanted;
}

export type Keep = 'session' | '7' | '30' | '0';
export const KEEP: { value: Keep; label: string }[] = [
	{ value: 'session', label: 'Until closed' },
	{ value: '7', label: '7 days' },
	{ value: '30', label: '30 days' },
	{ value: '0', label: 'No limit' }
];
export const keepOf = (s: Settings): Keep => (s.history === 'session' ? 'session' : (String(s.historyDays) as Keep));
export function keepPatch(keep: Keep): { history: HistoryMode; historyDays?: 7 | 30 | 0 } {
	return keep === 'session' ? { history: 'session' } : { history: 'keep', historyDays: Number(keep) as 7 | 30 | 0 };
}

export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
