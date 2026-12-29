// The .pinfold.json files: a full backup, or one collection to pass on.
import { t } from '../i18n/index.svelte.ts';
import type { PersonRef, Pin, PinId } from '../api/types.ts';
import { convertFollows } from './convert-old.ts';
import { save, type Change } from './db.ts';
import { followBoard, followEntries, followPerson, followTopic } from './follows.svelte.ts';
import { library, rankInFile, withPins } from './library.svelte.ts';
import type { Collection, Follow, SaveResult, Settings } from './model.ts';
import { DEFAULTS, settings, settingsTable, validSettings } from './settings.svelte.ts';
import { collectionTable, followTable, hiddenKey, hiddenTable, pinTable, type Entry, type HiddenItem } from './tables.svelte.ts';
import { boardOf, isObject, listOf, nameOf, numberOf, personOf, pinIdOf, pinOf, uniqueBy, type Raw } from './validate.ts';

export type BackupProblem =
	| 'not-ready'     // the library is not loaded, so a file would be incomplete
	| 'not-found'
	| 'too-large' | 'too-many'
	| 'not-pinfold'   // not JSON, or some other file
	| 'newer';        // made by a later version of the app
export class BackupError extends Error {
	readonly problem: BackupProblem;
	constructor(problem: BackupProblem) {
		super(problem);
		this.problem = problem;
	}
}

export const LIMITS = {
	collection: { pins: 3000, bytes: 12_000_000 },
	/** The size ends it first: a picture takes about 1,000 bytes. */
	backup: { pins: 50_000, bytes: 50_000_000 }
};
export const FILE_MIME = 'application/json';
const MAX_FOLLOWS = 5000;
const MAX_COLLECTIONS = 5000;

// Looks and filters only. Privacy choices and history are not carried by a file.
const CARRIED = [
	'theme', 'accent', 'tileSize', 'reduceMotion', 'lessData', 'loopShort', 'hideAi', 'hideShopping'
] as const satisfies (keyof Settings)[];

export interface BackupPreview {
	kind: 'backup' | 'collection' | 'subscriptions';
	/** Only for a collection. */
	name: string;
	/** When a backup was made, if the file says so. */
	madeAt?: number;
	counts: {
		pins: number;
		/** Pins that are not saved here yet. */
		newPins: number;
		collections: number; follows: number; hiddenPins: number; hiddenPeople: number;
	};
	/** Entries left out because they are not valid. */
	rejected: number;
	data: {
		pins: { pin: Pin; rank: number }[];
		collections: Collection[];
		follows: Follow[];
		hiddenPins: Pin[];
		hiddenPeople: PersonRef[];
		settings: Partial<Settings>;
	};
}

const bytesOf = (...texts: string[]) => new Blob(texts).size;

/** The file in pieces of about this many characters. A large backup in one would need twice the memory. */
const PIECE = 1_000_000;

function fileOf(kind: 'backup' | 'collection', pins: number, body: object): string[] {
	if (pins > LIMITS[kind].pins) throw new BackupError('too-many');
	const pieces: string[] = [];
	let piece = '';
	const add = (text: string) => {
		piece += text;
		if (piece.length < PIECE) return;
		pieces.push(piece);
		piece = '';
	};
	Object.entries({ app: 'pinfold', format: 2, kind, ...body }).forEach(([key, value], i) => {
		add(`${i > 0 ? ',' : '{'}${JSON.stringify(key)}:`);
		if (!Array.isArray(value)) return add(JSON.stringify(value));
		value.forEach((one, n) => add(`${n > 0 ? ',' : '['}${JSON.stringify(one)}`));
		add(value.length > 0 ? ']' : '[]');
	});
	add('}');
	if (piece) pieces.push(piece);
	if (bytesOf(...pieces) > LIMITS[kind].bytes) throw new BackupError('too-large');
	return pieces;
}

/** The pieces of the file. Throws BackupError when the data is not loaded or too big to be read back. */
export function exportAll(): string[] {
	if (!library.ready || !followTable.loaded || !hiddenTable.loaded || !settingsTable.loaded) throw new BackupError('not-ready');
	const hidden = hiddenTable.entries.map((e) => e.value);
	return fileOf('backup', library.pins.length, {
		madeAt: Date.now(),
		pins: library.pins.map(({ pin, rank }) => ({ pin, rank: rankInFile(rank) })),
		collections: library.collections.map(({ board, ...c }) => c),
		follows: followTable.entries.map((e) => e.value),
		hiddenPins: hidden.flatMap((h) => (h.kind === 'pin' ? [h.pin] : [])),
		hiddenPeople: hidden.flatMap((h) => (h.kind === 'person' ? [h.person] : [])),
		settings: Object.fromEntries(CARRIED.map((k) => [k, settings.current[k]]))
	});
}

/** Throws BackupError, `too-many` above the limit. */
export function exportCollection(id: string): string {
	const c = library.collections.find((x) => x.id === id);
	if (!c) throw new BackupError(library.ready ? 'not-found' : 'not-ready');
	const pins = c.pinIds.map((p) => library.get(p)).filter((p) => p !== null);
	return fileOf('collection', pins.length, { name: c.name, pins }).join('');
}

export function fileName(collection?: string): string {
	const safe = (collection ?? '').replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40).toWellFormed().replace(/^-+|-+$/g, '');
	const d = new Date();
	const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
	return collection === undefined ? `pinfold-backup-${day}.pinfold.json` : `${safe || 'collection'}.pinfold.json`;
}

function followOf(raw: unknown): Follow | null {
	if (!isObject(raw)) return null;
	const at = numberOf(raw.addedAt, Number.MAX_SAFE_INTEGER, Date.now());
	if (raw.kind === 'topic' && isObject(raw.topic)) {
		const { id, name } = raw.topic;
		const known = nameOf(name);
		return known ? followTopic({ id: typeof id === 'string' && /^\d{1,25}$/.test(id) ? id : null, name: known }, at) : null;
	}
	const board = raw.kind === 'board' ? boardOf(raw.board) : null;
	if (board) return followBoard(board, at);
	const person = raw.kind === 'person' ? personOf(raw.person) : null;
	return person && followPerson(person, at);
}

const time = (v: unknown) => numberOf(v, Number.MAX_SAFE_INTEGER, Date.now());

/** Checks a file and says what is in it. Changes nothing. Throws BackupError. */
export function readBackup(text: string): BackupPreview {
	if (text.length > LIMITS.backup.bytes || bytesOf(text) > LIMITS.backup.bytes) throw new BackupError('too-large');
	let file: unknown;
	try {
		file = JSON.parse(text.replace(/^\uFEFF/, ''));
	} catch {
		throw new BackupError('not-pinfold');
	}
	if (!isObject(file)) throw new BackupError('not-pinfold');
	if (file.app === undefined && file.version === 1) return readSubscriptions(file);
	if (file.app !== 'pinfold' || typeof file.format !== 'number') throw new BackupError('not-pinfold');
	if (file.format > 2) throw new BackupError('newer');
	const kind = file.kind;
	if (file.format !== 2 || (kind !== 'backup' && kind !== 'collection')) throw new BackupError('not-pinfold');
	if (bytesOf(text) > LIMITS[kind].bytes) throw new BackupError('too-large');

	let rejected = 0;
	function valid<T>(raw: unknown, max: number, read: (v: unknown) => T | null): T[] {
		const all = listOf(raw);
		if (all.length > max) throw new BackupError('too-many');
		const good = all.map(read).filter((v) => v !== null);
		rejected += all.length - good.length;
		return good;
	}

	if (kind === 'collection') {
		const pins = uniqueBy(valid(file.pins, LIMITS.collection.pins, pinOf), (p) => p.id);
		const now = Date.now();
		const name = nameOf(file.name) || t('library.shared');
		// The id is made here, so applying the same preview twice still gives one collection.
		const collection = { id: crypto.randomUUID(), name, pinIds: pins.map((p) => p.id), createdAt: now, updatedAt: now };
		return preview('collection', name, rejected, {
			pins: pins.map((pin) => ({ pin, rank: 0 })),
			collections: [collection],
			follows: [], hiddenPins: [], hiddenPeople: [], settings: {}
		});
	}

	const pins = uniqueBy(
		valid(file.pins, LIMITS.backup.pins, (raw) => {
			const pin = isObject(raw) ? pinOf(raw.pin) : null;
			return pin && { pin, rank: numberOf((raw as Raw).rank, Number.MAX_SAFE_INTEGER) };
		}),
		(s) => s.pin.id
	);
	const inFile = new Set<PinId>(pins.map((s) => s.pin.id));
	const collections = uniqueBy(
		valid(file.collections, MAX_COLLECTIONS, (raw): Collection | null => {
			if (!isObject(raw)) return null;
			const pinIds = listOf(raw.pinIds).map(pinIdOf).filter((id) => id !== null && inFile.has(id)) as PinId[];
			return {
				id: typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(raw.id) ? raw.id : crypto.randomUUID(),
				name: nameOf(raw.name) || t('library.untitled'),
				pinIds: [...new Set(pinIds)],
				createdAt: time(raw.createdAt),
				updatedAt: time(raw.updatedAt)
			};
		}),
		(c) => c.id
	);
	const data: BackupPreview['data'] = {
		pins,
		collections,
		follows: uniqueBy(valid(file.follows, MAX_FOLLOWS, followOf), (f) => f.key),
		hiddenPins: uniqueBy(valid(file.hiddenPins, LIMITS.backup.pins, pinOf), (p) => p.id),
		hiddenPeople: uniqueBy(valid(file.hiddenPeople, MAX_FOLLOWS, personOf), (p) => p.username.toLowerCase()),
		settings: carried(isObject(file.settings) ? file.settings : {})
	};
	const madeAt = numberOf(file.madeAt, Date.now());
	return { ...preview('backup', '', rejected, data), madeAt: madeAt || undefined };
}

function carried(raw: Raw): Partial<Settings> {
	const present = CARRIED.filter((k) => Object.hasOwn(raw, k) && Object.hasOwn(DEFAULTS, k));
	return validSettings(Object.fromEntries(present.map((k) => [k, raw[k]])));
}

/** The export of the unreleased builds: who and what is followed, and hidden people. */
function readSubscriptions(file: Raw): BackupPreview {
	const lists = [file.users, file.topics, file.boards, file.hiddenPinners].map(listOf);
	if (lists.some((l) => l.length > MAX_FOLLOWS)) throw new BackupError('too-many');
	const old = convertFollows(file);
	const follows = old.follows.map(followOf).filter((f) => f !== null);
	const hiddenPeople = old.hiddenPeople.map(personOf).filter((p) => p !== null);
	const given = lists.reduce((n, l) => n + l.length, 0);
	return preview('subscriptions', '', given - follows.length - hiddenPeople.length, {
		pins: [], collections: [], follows, hiddenPins: [], hiddenPeople, settings: {}
	});
}

function preview(kind: BackupPreview['kind'], name: string, rejected: number, data: BackupPreview['data']): BackupPreview {
	return {
		kind,
		name,
		counts: {
			pins: data.pins.length,
			newPins: data.pins.filter((s) => !library.isSaved(s.pin.id)).length,
			collections: data.collections.length,
			follows: data.follows.length,
			hiddenPins: data.hiddenPins.length,
			hiddenPeople: data.hiddenPeople.length
		},
		rejected,
		data
	};
}

/** Adds to what is here and removes nothing. All of it is saved, or none of it. */
export function applyBackup({ kind, data }: BackupPreview): Promise<SaveResult> {
	return save([pinTable, collectionTable, followTable, hiddenTable, settingsTable], () => {
		const changes: Change[] = [
			pinTable.change(kind === 'backup' ? restoredPins(data.pins) : withPins(data.pins.map((s) => s.pin))),
			collectionTable.change(mergedCollections(data.collections))
		];
		if (data.follows.length > 0) {
			changes.push(followTable.change(followEntries([...followTable.entries.map((e) => e.value), ...data.follows])));
		}
		const hide: [string, HiddenItem][] = [
			...data.hiddenPins.map((pin): [string, HiddenItem] => [hiddenKey('pin', pin.id), { kind: 'pin', pin }]),
			...data.hiddenPeople.map((person): [string, HiddenItem] => [
				hiddenKey('person', person.username), { kind: 'person', person }
			])
		];
		const newHidden = hide.filter(([key]) => !hiddenTable.get(key));
		const top = hiddenTable.nextOrder + newHidden.length;
		changes.push(
			hiddenTable.change([...hiddenTable.entries, ...newHidden.map(([key, value], i) => ({ key, order: top - i, value }))]),
			settingsTable.change(data.settings)
		);
		return changes;
	});
}

/** Pins keep the place they had, but none may sit above what is saved from now on. */
function restoredPins(saved: BackupPreview['data']['pins']): Entry<Pin>[] {
	const all = new Map(withPins(saved.map((s) => s.pin)).map((e) => [e.key, e]));
	let last = Date.now() + 1;
	for (const { pin, rank } of saved) {
		if (pinTable.get(pin.id)) continue;
		// A rank that is no date stays one, see rankInFile().
		const part = rank % 1;
		last = Math.min(rank, Math.ceil(last - part) - 1 + part);
		all.set(pin.id, { key: pin.id, order: last, value: all.get(pin.id)!.value });
	}
	return [...all.values()];
}

function mergedCollections(added: Collection[]): Entry<Collection>[] {
	const merged = collectionTable.entries.map((e) => {
		const there = new Set(e.value.pinIds);
		const more = added.find((c) => c.id === e.key)?.pinIds.filter((id) => !there.has(id)) ?? [];
		return more.length > 0
			? { ...e, value: { ...e.value, pinIds: [...e.value.pinIds, ...more], updatedAt: Date.now() } }
			: e;
	});
	const fresh = added.filter((c) => !collectionTable.get(c.id));
	const top = collectionTable.nextOrder + fresh.length;
	return [...merged, ...fresh.map((value, i) => ({ key: value.id, order: top - i, value }))];
}
