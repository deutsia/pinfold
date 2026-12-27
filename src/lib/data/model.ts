import type { BoardRef, PersonRef, Pin, PinId } from '../api/types.ts';
import type { Topic } from '../api/index.ts';

export interface SavedPin { pin: Pin; rank: number }            // higher rank = shown first; new saves use Date.now()
export interface Collection { id: string; name: string; pinIds: PinId[]; createdAt: number; updatedAt: number }
export type Follow =
	| { kind: 'topic'; key: string; topic: Topic; addedAt: number }
	| { kind: 'board'; key: string; board: BoardRef; addedAt: number }
	| { kind: 'person'; key: string; person: PersonRef; addedAt: number };
export type HistoryMode = 'keep' | 'session' | 'off';
export interface Settings {
	theme: 'system' | 'light' | 'dark' | 'black';
	accent: 'rose' | 'leaf' | 'ochre' | 'sea' | 'iris' | 'ink';
	tileSize: 'small' | 'normal' | 'large';
	reduceMotion: boolean; lessData: boolean; loopShort: boolean;
	history: HistoryMode; historyDays: 7 | 30 | 0; recentSearches: boolean;
	onlineSuggestions: boolean; suggestionsDeclined: boolean; hideAi: boolean; hideShopping: boolean;
	hideInRecents: boolean; blockScreenshots: boolean; appLock: boolean;
	askBeforeOpening: boolean; clearCacheOnStart: boolean;
	/** The instance that was used last, for turning it on again. The router alone knows whether one is on. */
	instance: string;
	/** Addresses the user typed that worked, to pick from. The newest is first. */
	instances: string[];
	onboarded: boolean;
}
export type SaveResult = { ok: true } | { ok: false; reason: 'full' | 'error' };
