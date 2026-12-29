import type { Op } from '../native/index.ts';
import type { SettingsStore } from './contracts.ts';
import { readAll, save, type Change } from './db.ts';
import type { Settings } from './model.ts';
import { historyTable, putOp, recentTable, withinLimits } from './tables.svelte.ts';

export const DEFAULTS: Settings = {
	theme: 'system',
	accent: 'rose',
	tileSize: 'normal',
	reduceMotion: false,
	lessData: false,
	loopShort: true,
	history: 'off',
	historyDays: 30,
	historyOn: 'keep',
	recentSearches: true,
	onlineSuggestions: false,
	suggestionsDeclined: false,
	hideAi: true,
	hideShopping: false,
	hideInRecents: true,
	blockScreenshots: false,
	appLock: false,
	askBeforeOpening: true,
	clearCacheOnStart: true,
	instance: '',
	instances: [],
	lastBackup: 0,
	onboarded: false
};

const CHOICES: { [K in keyof Settings]?: readonly Settings[K][] } = {
	theme: ['system', 'light', 'dark', 'black'],
	accent: ['rose', 'leaf', 'ochre', 'sea', 'iris', 'ink'],
	tileSize: ['small', 'normal', 'large'],
	history: ['keep', 'session', 'off'],
	historyDays: [7, 30, 0],
	historyOn: ['keep', 'session']
};

/** Older versions kept 20 and dropped the rest. There is room for those and more, so that none has to go. */
export const MAX_INSTANCES = 50;
const isAddress = (value: unknown) => typeof value === 'string' && value.length <= 400;

/** The entries that are real settings with a value the app knows. */
export function validSettings(raw: Record<string, unknown>): Partial<Settings> {
	const good = Object.entries(raw).filter(([key, value]) => {
		if (!Object.hasOwn(DEFAULTS, key)) return false;
		const choices: readonly unknown[] | undefined = CHOICES[key as keyof Settings];
		if (choices) return choices.includes(value);
		if (key === 'instance') return isAddress(value);
		if (key === 'instances') return Array.isArray(value) && value.length <= MAX_INSTANCES && value.every(isAddress);
		if (key === 'lastBackup') return Number.isSafeInteger(value) && (value as number) >= 0;
		return typeof value === 'boolean';
	});
	return Object.fromEntries(good) as Partial<Settings>;
}

let current = $state.raw<Settings>({ ...DEFAULTS });
let loading: Promise<void> | null = null;
/** Settings found in the store, so that a lost row is not mistaken for a choice. */
let chosen: ReadonlySet<string> = new Set();
let loaded = false;

async function read() {
	const raw: Record<string, unknown> = {};
	for (const { k, v } of await readAll('setting')) {
		try {
			raw[k] = JSON.parse(v);
		} catch {
			// Falls back to the default.
		}
	}
	const found = validSettings(raw);
	chosen = new Set(Object.keys(found));
	current = { ...DEFAULTS, ...found };
	loaded = true;
}

export const settingsTable = {
	load(): Promise<void> {
		loading ??= read().catch((e: unknown) => {
			loading = null;
			throw e;
		});
		return loading;
	},
	reload(): Promise<void> {
		loading = null;
		return settingsTable.load();
	},
	/** True when the user, not a default, turned history away from `keep`. */
	get historyDeclined() {
		return chosen.has('history') && current.history !== 'keep';
	},
	/** True for a value of the user's own, as opposed to a default. */
	isChosen: (key: keyof Settings) => chosen.has(key),
	get loaded() {
		return loaded;
	},
	change(wanted: Partial<Settings>): Change {
		const { history } = current;
		const patch = wanted.history === 'off' && history !== 'off' ? { ...wanted, historyOn: history } : wanted;
		return {
			ops: Object.entries(patch).map(([k, v]) => ({ ns: 'setting', k, v: JSON.stringify(v) })),
			apply() {
				chosen = new Set([...chosen, ...Object.keys(patch)]);
				current = { ...current, ...patch };
			}
		};
	}
};

/** What a new history choice does to the entries. In `session` they live in memory only. */
export function historyChange(next: Settings, entries = historyTable.entries): Change {
	const left = next.history === 'off' ? [] : withinLimits(entries, next.historyDays);
	const { ops, apply } = historyTable.change(left);
	const remove = (): Op[] => historyTable.entries.map((e) => ({ ns: 'history', k: e.key, v: null }));
	if (next.history !== 'keep') return { ops: remove(), apply };
	return { ops: current.history === 'keep' ? ops : left.map((e) => putOp('history', e)), apply };
}

export const settings: SettingsStore = {
	get current() {
		return current;
	},
	set: (patch) =>
		save([settingsTable, historyTable, recentTable], () => {
			const good = validSettings(patch);
			const asked = Object.values(patch).filter((v) => v !== undefined).length;
			if (Object.keys(good).length !== asked) throw new Error('not a setting');
			const next = { ...current, ...good };
			const changes = [settingsTable.change(good)];
			if ('history' in good || 'historyDays' in good) changes.push(historyChange(next));
			if (!next.recentSearches) changes.push(recentTable.change([]));
			return changes;
		})
};
