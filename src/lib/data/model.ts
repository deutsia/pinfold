import type { BoardRef, PersonRef, Pin, PinId } from '../api/types.ts';
import type { Topic } from '../api/index.ts';

export interface SavedPin { pin: Pin; rank: number }            // higher rank = shown first; new saves use Date.now()
export interface Collection {
	id: string; name: string; pinIds: PinId[]; createdAt: number; updatedAt: number;
	/** Made from a whole board. Stays on this phone: no file and no link has it. */
	board?: SavedBoard;
}
/** How far the saving of a board has come, so that it can go on later. */
export interface SavedBoard {
	id: string;
	/** How many pictures Pinterest says there are. */
	total: number;
	/** How many were looked at, and how many of those the settings leave out. */
	read: number; out: number;
	/** The page that comes next. Null is the first one. */
	cursor: string | null;
	done: boolean;
	/** The rank of the first picture, so that all of them stand in All saved in the order of the board. */
	top: number;
}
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
	/** What `history` was before it was turned off, for turning it on again. */
	historyOn: Exclude<HistoryMode, 'off'>;
	onlineSuggestions: boolean; suggestionsDeclined: boolean; hideAi: boolean; hideShopping: boolean;
	hideInRecents: boolean; blockScreenshots: boolean; appLock: boolean;
	askBeforeOpening: boolean; clearCacheOnStart: boolean;
	/** The instance that was used last, for the switch. Only older versions kept one here that is not in `instances`. The router alone knows whether one is on. */
	instance: string;
	/** Addresses the user typed, to pick from. */
	instances: string[];
	/** When a backup was last saved from this phone. 0 before the first one. */
	lastBackup: number;
	onboarded: boolean;
}
export type SaveResult = { ok: true } | { ok: false; reason: 'full' | 'error' };
