// Shapes of the data stores from section 4.9 of the plan. J2's stores satisfy these; screens rely on them.
import type { PersonRef, Pin, PinId } from '../api/types.ts';
import type { Collection, Follow, HistoryMode, SavedBoard, SavedPin, SaveResult, Settings } from './model.ts';

export type Undoable = { result: SaveResult; undo: () => Promise<SaveResult> };

export interface Library {
	readonly ready: boolean;
	readonly pins: SavedPin[];
	readonly collections: Collection[];
	isSaved(id: PinId): boolean;
	get(id: PinId): Pin | null;
	inCollections(id: PinId): Collection[];
	save(pin: Pin, collectionId?: string): Promise<SaveResult>;
	/** Out of the library and of every collection, all at once or not at all. */
	remove(ids: PinId[]): Promise<Undoable>;
	createCollection(name: string, pins?: Pin[]): Promise<{ result: SaveResult; id: string }>;
	/** An empty collection for the pictures of a board. fillFromBoard() puts them in. */
	createForBoard(name: string, board: { id: string; total: number }): Promise<{ result: SaveResult; id: string }>;
	/** Puts pictures at the end and notes how far the board was read. Does nothing once the collection is gone. */
	fillFromBoard(id: string, pins: Pin[], board: SavedBoard): Promise<SaveResult>;
	/** Puts pictures at the front, all at once or not at all, and takes them out of `from`. */
	addToCollection(id: string, pins: Pin[], from?: string): Promise<Undoable>;
	renameCollection(id: string, name: string): Promise<SaveResult>;
	/** `unsave`: with its pictures, except those that are in other collections too. */
	deleteCollection(id: string, unsave?: boolean): Promise<Undoable>;
	removeFromCollection(id: string, pinIds: PinId[]): Promise<Undoable>;
}
export interface Follows {
	readonly list: Follow[];
	isFollowed(key: string): boolean;
	/** What is new goes to the top, or to the place `at`. */
	toggle(follow: Follow, at?: number): Promise<SaveResult>;
	replaceAll(list: Follow[]): Promise<SaveResult>;
}
export interface Hidden {
	readonly pins: Pin[];
	readonly people: PersonRef[];
	hidePin(pin: Pin): Promise<SaveResult>;
	hidePerson(person: PersonRef): Promise<SaveResult>;
	/** key is the pin id or the username */
	unhide(kind: 'pin' | 'person', key: string): Promise<SaveResult>;
	allows(pin: Pin): boolean;
}
export interface HistoryEntry { pin: Pin; at: number }
/** `gone` counts the pictures that left the list. `possible` turns false once there was another choice after this one, except turning it on again. */
export type Emptied = Undoable & { possible: () => boolean; gone: number };
export interface History {
	readonly entries: HistoryEntry[];
	add(pin: Pin): Promise<SaveResult>;
	/** `possible` turns false when the history was cleared or turned off, or the picture was looked at again. */
	remove(id: PinId): Promise<Undoable & { possible: () => boolean }>;
	clear(): Promise<Emptied>;
	/** Another choice of how long pictures are kept. Undo brings back the choice and what it took off the list. */
	keep(choice: Partial<Pick<Settings, 'history' | 'historyDays'>>): Promise<Emptied>;
	setMode(mode: HistoryMode): Promise<SaveResult>;
}
export interface Searches {
	readonly list: string[];
	add(q: string): Promise<SaveResult>;
	/** Brings back a list that was cleared, all at once or not at all. Fails while recent searches are off. */
	putBack(old: string[]): Promise<SaveResult>;
	remove(q: string): Promise<SaveResult>;
	clear(): Promise<SaveResult>;
}
export interface SettingsStore {
	readonly current: Settings;
	set(patch: Partial<Settings>): Promise<SaveResult>;
}
export interface FeedSnapshot { pins: Pin[]; sourceKeys: string[]; at: number }
