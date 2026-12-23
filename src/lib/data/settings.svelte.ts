// Memory-only stand-in from W0 so that J3 can build against it. J2 replaces this file.
import type { SettingsStore } from './contracts.ts';
import type { Settings } from './model.ts';

export const DEFAULTS: Settings = {
	theme: 'system',
	accent: 'rose',
	tileSize: 'normal',
	reduceMotion: false,
	lessData: false,
	loopShort: true,
	history: 'off',
	historyDays: 30,
	recentSearches: false,
	onlineSuggestions: false,
	hideAi: false,
	hideShopping: false,
	hideInRecents: true,
	blockScreenshots: false,
	appLock: false,
	askBeforeOpening: true,
	clearCacheOnStart: true,
	cacheMb: 250,
	onboarded: false
};

let current = $state.raw<Settings>({ ...DEFAULTS });

export const settings: SettingsStore = {
	get current() {
		return current;
	},
	async set(patch) {
		current = { ...current, ...patch };
		return { ok: true };
	},
	async resetAppearance() {
		const { theme, accent, tileSize, reduceMotion } = DEFAULTS;
		current = { ...current, theme, accent, tileSize, reduceMotion };
		return { ok: true };
	}
};
