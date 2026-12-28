// Moves what older versions kept in localStorage into the store. The rule above all others: no saved pin is lost.
// Old favourites, collages, follows and settings stay untouched until the copy has been read back and compared.
import { t } from '../i18n/index.svelte.ts';
import type { Pin, PinId } from '../api/types.ts';
import { codeOf, Router, Store, type BlockReason, type Ns, type Op, type RouteConfig } from '../native/index.ts';
import { PinConverter, convertFollows, type OldFollows } from './convert-old.ts';
import { readAll, serial } from './db.ts';
import { hasPicture, movedOldPins } from './library.svelte.ts';
import type { Collection, Settings } from './model.ts';
import { SEARCH_LIMIT, searchKey } from './searches.svelte.ts';
import { settingsTable } from './settings.svelte.ts';
import { allTables, hiddenKey, HISTORY_LIMIT, putOp } from './tables.svelte.ts';
import { isObject, listOf, uniqueBy, type Raw } from './validate.ts';

export interface MigrationReport {
	status: 'none' | 'done' | 'already' | 'failed';
	counts: { favorites: number; collections: number; collectionPins: number; follows: number; hidden: number; history: number };
	/** Old keys whose text could not be fully read. readDamaged() gives the text. */
	damaged: string[];
	routeNeedsChoice: boolean;
	/** Only with `failed`. */
	reason?: 'full' | 'error';
}

const KEEP_OLD_MS = 14 * 86_400_000;
const FAVORITES = 'pinfold-favorites';
const COLLAGES = 'pinfold-collages';
const FOLLOWS = 'pinfold-follows';
const SETTINGS = 'pinfold-settings';
const SEARCHES = 'pinfold-search-history';
const HISTORY = 'pinfold-history';
const SAFETY_COPIES = [FAVORITES, COLLAGES, FOLLOWS, SETTINGS];
const DELETED_AT_ONCE = [SEARCHES, HISTORY, 'pinfold-feed-cache', 'pinfold-feed-last-seen'];
const ALL_KEYS = [...SAFETY_COPIES, ...DELETED_AT_ONCE];

const MARKER = 'migration';
const DAMAGED = 'damaged:';
// Android refuses to read a database row above about 2 MB, and one damaged key can hold 5 million characters.
const DAMAGED_PART = 250_000;

const I2P_INSTANCE = 'proxyrr4qmb46amdiufytunrs6joupqzedxgakcgddmbwbawjk7a.b32.i2p';
const RETIRED_INSTANCES = ['binternet.privacyredirect.com', 'binternet.lunar.icu'];

interface OldCollage { id: string; name: string; pins: Pin[]; createdAt: number; updatedAt: number }
interface OldData {
	favorites: Pin[];
	/** Every pin of the library: favourites first, then the rest of the collages. */
	pins: Pin[];
	collages: OldCollage[];
	follows: OldFollows;
	settings: Raw;
	settingsDamaged: boolean;
	searches: string[];
	history: { pin: Pin; at: number }[];
	damaged: Map<string, string>;
}

function readOldTexts(): Map<string, string> {
	const texts = new Map<string, string>();
	for (const key of ALL_KEYS) {
		const text = localStorage.getItem(key);
		if (text !== null) texts.set(key, text);
	}
	return texts;
}

const removeOld = (keys: string[]) => {
	for (const key of keys) localStorage.removeItem(key);
};

const timeOf = (v: unknown, otherwise: number) => {
	const at = typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN;
	return Number.isFinite(at) && at > 0 ? at : otherwise;
};

/** Repeated ids become one pin; a copy that still has its picture wins. */
function onePerId(pins: Pin[]): Pin[] {
	const best = new Map<PinId, Pin>();
	for (const pin of pins) {
		const known = best.get(pin.id);
		if (!known || (!hasPicture(known) && hasPicture(pin))) best.set(pin.id, pin);
	}
	return [...best.values()];
}

function convert(texts: Map<string, string>, now: number): OldData {
	const damaged = new Map<string, string>();
	const markDamaged = (key: string) => damaged.set(key, texts.get(key)!);

	function parsed<T>(key: string, fits: (v: unknown) => v is T, otherwise: T): T {
		const text = texts.get(key);
		if (text === undefined) return otherwise;
		try {
			const value: unknown = JSON.parse(text);
			if (fits(value)) return value;
		} catch {
			// Reported below.
		}
		markDamaged(key);
		return otherwise;
	}
	const isList = (v: unknown): v is unknown[] => Array.isArray(v);

	const converter = new PinConverter();
	const known = new Map<string, Pin>();
	function pinsOf(raw: unknown[], key: string): Pin[] {
		return raw.flatMap((r) => {
			const pin = converter.pin(r);
			if (!pin) {
				markDamaged(key);
				return [];
			}
			const old = String((r as Raw).id);
			if (!known.has(old)) known.set(old, pin);
			return [pin];
		});
	}

	const favorites = onePerId(pinsOf(parsed(FAVORITES, isList, []), FAVORITES));

	const usedIds = new Set<string>();
	const collages = parsed(COLLAGES, isList, []).flatMap((raw, i): OldCollage[] => {
		if (!isObject(raw)) {
			markDamaged(COLLAGES);
			return [];
		}
		if (!Array.isArray(raw.pins)) markDamaged(COLLAGES);
		let id = typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(raw.id) ? raw.id : `old-${i}`;
		while (usedIds.has(id)) id = `${id}-${i}`;
		usedIds.add(id);
		const createdAt = timeOf(raw.createdAt, now);
		return [
			{
				id,
				name: typeof raw.name === 'string' && raw.name.trim() !== '' ? raw.name : t('library.untitled'),
				pins: onePerId(pinsOf(listOf(raw.pins), COLLAGES)),
				createdAt,
				updatedAt: timeOf(raw.updatedAt, createdAt)
			}
		];
	});

	const history = parsed(HISTORY, isList, []).flatMap((raw, i) => {
		const [pin] = isObject(raw) ? pinsOf([raw.pin], HISTORY) : [];
		if (!pin) markDamaged(HISTORY);
		return pin ? [{ pin, at: timeOf((raw as Raw).viewedAt, now - i) }] : [];
	});
	const searches = parsed(SEARCHES, isList, []).filter((q): q is string => {
		if (typeof q !== 'string') markDamaged(SEARCHES);
		return typeof q === 'string' && searchKey(q) !== '';
	});

	const settings = parsed(SETTINGS, isObject, {});
	const proxyFits = settings.proxyUrl === undefined || typeof settings.proxyUrl === 'string';
	if (!proxyFits) markDamaged(SETTINGS);

	return {
		favorites,
		pins: onePerId([...favorites, ...collages.flatMap((c) => c.pins)]),
		collages,
		follows: convertFollows(parsed(FOLLOWS, isObject, {}), known),
		settings,
		settingsDamaged: damaged.has(SETTINGS),
		searches: uniqueBy(searches, searchKey).slice(0, SEARCH_LIMIT),
		history: uniqueBy(history, (h) => h.pin.id).slice(0, HISTORY_LIMIT),
		damaged
	};
}

/** Newest first, as the old app listed them, led by "Favorites" when that is still a separate group. */
function collectionsOf(old: OldData, now: number): Collection[] {
	const all = old.collages.map(({ pins, ...c }) => ({ ...c, pinIds: pins.map((p) => p.id) }));
	if (old.favorites.length === 0 || old.pins.length === old.favorites.length) return all;
	let id = 'favorites';
	while (all.some((c) => c.id === id)) id += '-1';
	return [
		{ id, name: t('library.favorites'), pinIds: old.favorites.map((p) => p.id), createdAt: now, updatedAt: now },
		...all
	];
}

const ACCENTS: Record<string, Settings['accent']> = {
	rose: 'rose', sunset: 'rose', sage: 'leaf', amber: 'ochre', ocean: 'sea', lavender: 'iris'
};

function settingsOf(old: OldData): Partial<Settings> {
	const { theme, themeColor } = old.settings;
	return {
		theme: theme === 'light' ? 'light' : 'dark',
		accent: ACCENTS[String(themeColor)] ?? 'rose',
		// Everything the user has now stays, however old it is.
		...(old.history.length > 0 ? { history: 'keep', historyDays: 0 } : {}),
		...(old.searches.length > 0 ? { recentSearches: true } : {}),
		onboarded: true
	};
}

function routeOf(old: OldData): RouteConfig | BlockReason {
	if (old.settingsDamaged) return 'damaged';
	const address = String(old.settings.proxyUrl ?? '').trim();
	if (address === '') return { mode: 'direct' };
	let url: URL;
	try {
		url = new URL(address);
	} catch {
		return 'damaged';
	}
	const { hostname, href } = url;
	if (RETIRED_INSTANCES.includes(hostname)) return 'retired-instance';
	return { mode: 'instance', base: href.replace(/\/+$/, ''), images: hostname === I2P_INSTANCE ? 'path' : 'query' };
}

/** Turns the old instance on, once. What was chosen since, or by an earlier attempt, is left alone. True = the user must choose. */
async function moveRoute(old: OldData): Promise<boolean> {
	try {
		if ((await Router.getRoute()).blocked !== 'unset') return await routeBlocked();
		const wanted = routeOf(old);
		if (typeof wanted === 'string') {
			await Router.block({ reason: wanted });
		} else {
			try {
				await Router.setRoute({ config: wanted });
			} catch {
				// Never Pinterest instead: the user had asked for something else.
				await Router.block({ reason: 'damaged' });
			}
		}
	} catch {
		// The router stays blocked, which routeBlocked reports.
	}
	return routeBlocked();
}

async function routeBlocked(): Promise<boolean> {
	try {
		return (await Router.getRoute()).blocked !== null;
	} catch {
		return true;
	}
}

type Rows = Map<Ns, Map<string, string>>;
const NAMESPACES: Ns[] = ['pin', 'collection', 'follow', 'hidden', 'history', 'recent', 'setting', 'meta'];

async function readRows(): Promise<Rows> {
	const rows: Rows = new Map();
	for (const ns of NAMESPACES) rows.set(ns, new Map((await readAll(ns)).map((r) => [r.k, r.v])));
	return rows;
}

const ordersIn = (rows: Map<string, string>) =>
	[...rows.values()].flatMap((v) => {
		try {
			const { order } = JSON.parse(v) as { order: unknown };
			return typeof order === 'number' ? [order] : [];
		} catch {
			return [];
		}
	});

/** Rows for the old data. `present` holds what the user saved after an earlier failed attempt; it wins. */
function rowsOf(old: OldData, present: Rows, now: number): Op[] {
	const ops: Op[] = [];
	const add = (ns: Ns, list: { key: string; order?: number; value: unknown }[]) => {
		const there = present.get(ns)!;
		const top = Math.min(now, ...ordersIn(there).map((o) => o - 1));
		list.forEach((e, i) => {
			if (!there.has(e.key)) ops.push(putOp(ns, { ...e, order: e.order ?? top - i }));
		});
	};
	add('pin', old.pins.map((value) => ({ key: value.id, value })));
	add('collection', collectionsOf(old, now).map((value) => ({ key: value.id, value })));
	add('follow', old.follows.follows.map((value) => ({ key: value.key, value })));
	add('hidden', [
		...old.follows.hiddenPeople.map((person) => ({
			key: hiddenKey('person', person.username),
			value: { kind: 'person', person }
		})),
		...old.follows.hiddenPins.map((pin) => ({ key: hiddenKey('pin', pin.id), value: { kind: 'pin', pin } }))
	]);
	add('history', old.history.map(({ pin, at }) => ({ key: pin.id, order: at, value: pin })));
	add('recent', old.searches.map((q) => ({ key: searchKey(q), value: q })));
	for (const [k, v] of Object.entries(settingsOf(old))) {
		if (k === 'onboarded' || !present.get('setting')!.has(k)) ops.push({ ns: 'setting', k, v: JSON.stringify(v) });
	}
	for (const [key, text] of old.damaged) {
		for (let i = 0; i * DAMAGED_PART < Math.max(text.length, 1); i++) {
			const k = `${DAMAGED}${key}${i === 0 ? '' : `#${String(i).padStart(3, '0')}`}`;
			ops.push({ ns: 'meta', k, v: JSON.stringify(text.slice(i * DAMAGED_PART, (i + 1) * DAMAGED_PART)) });
		}
	}
	return ops;
}

/** Equal text means equal order too, because the order is part of each row. */
async function matches(ops: Op[], old: OldData): Promise<boolean> {
	const rows = await readRows();
	return (
		ops.every(({ ns, k, v }) => rows.get(ns)?.get(k) === v) &&
		old.pins.every((p) => rows.get('pin')!.has(p.id)) &&
		rows.get('collection')!.size >= old.collages.length
	);
}

interface Marker {
	at: number;
	verified: boolean;
	/** The rank of the first moved picture. Not the time of the move when something was saved before it. */
	top: number;
}
const markerOp = (marker: Marker): Op => ({ ns: 'meta', k: MARKER, v: JSON.stringify(marker) });

function readMarker(text: string | undefined): Marker | null {
	if (text === undefined) return null;
	try {
		const m: unknown = JSON.parse(text);
		if (isObject(m)) {
			const at = timeOf(m.at, Infinity);
			return { at, verified: m.verified !== false, top: typeof m.top === 'number' ? m.top : at };
		}
	} catch {
		// Any marker means the move happened.
	}
	return { at: Infinity, verified: true, top: Infinity };
}

const damagedKeys = (keys: Iterable<string>) =>
	[...keys].filter((k) => k.startsWith(DAMAGED) && !k.includes('#')).map((k) => k.slice(DAMAGED.length));

async function run(): Promise<MigrationReport> {
	const report: MigrationReport = {
		status: 'failed',
		counts: { favorites: 0, collections: 0, collectionPins: 0, follows: 0, hidden: 0, history: 0 },
		damaged: [],
		routeNeedsChoice: true
	};
	try {
		const meta = new Map((await readAll('meta')).map((r) => [r.k, r.v]));
		const marker = readMarker(meta.get(MARKER));
		if (marker?.verified) {
			movedOldPins(marker.top);
			removeOld(DELETED_AT_ONCE);
			if (Date.now() - marker.at > KEEP_OLD_MS) removeOld(SAFETY_COPIES);
			return { ...report, status: 'already', damaged: damagedKeys(meta.keys()), routeNeedsChoice: await routeBlocked() };
		}

		const texts = readOldTexts();
		if (texts.size === 0) return { ...report, status: 'none', routeNeedsChoice: false };

		const now = Date.now();
		const old = convert(texts, now);
		report.counts = {
			favorites: old.favorites.length,
			collections: old.collages.length,
			collectionPins: old.collages.reduce((n, c) => n + c.pins.length, 0),
			follows: old.follows.follows.length,
			hidden: old.follows.hiddenPeople.length + old.follows.hiddenPins.length,
			history: old.history.length
		};
		report.damaged = [...old.damaged.keys()];
		report.routeNeedsChoice = await moveRoute(old);

		const present = await readRows();
		const at = marker?.at ?? now;
		const rows = rowsOf(old, present, now);
		const top = marker?.top ?? Math.max(...ordersIn(new Map(rows.filter((r) => r.ns === 'pin').map((r) => [r.k, r.v!]))), 0);
		const ops = [...rows, markerOp({ at, verified: false, top })];
		await Store.write({ ops });
		if (!(await matches(ops, old).catch(() => false))) {
			// If this fails as well, the unverified marker makes the next start fill in what is missing.
			await Store.write({ ops: ops.map((op) => ({ ...op, v: present.get(op.ns)!.get(op.k) ?? null })) });
			return { ...report, reason: 'error' };
		}
		report.status = 'done';
		movedOldPins(top);
		await Store.write({ ops: [markerOp({ at, verified: true, top })] })
			.then(() => removeOld(DELETED_AT_ONCE))
			.catch(() => {});
		await Promise.all([settingsTable, ...allTables].map((t) => (t.loaded ? t.reload() : null))).catch(() => {});
		return report;
	} catch (e) {
		return report.status === 'done' ? report : { ...report, reason: codeOf(e) === 'STORAGE_FULL' ? 'full' : 'error' };
	}
}

/**
 * Run once at start, before loadData() and before any screen or request. Never rejects.
 * After `failed` nothing old has been touched; calling it again is the "Try again" button.
 */
export function migrate(): Promise<MigrationReport> {
	return serial(run);
}

/** The old favourites and collages, for showing them read-only after `failed`. */
export function oldLibrary(): { pins: Pin[]; collections: Collection[] } {
	try {
		const now = Date.now();
		const old = convert(readOldTexts(), now);
		return { pins: old.pins, collections: collectionsOf(old, now) };
	} catch {
		return { pins: [], collections: [] };
	}
}

/** The old text that could not be fully read, for export. Before a finished migration it comes from the old copy. */
export async function readDamaged(): Promise<{ key: string; text: string }[]> {
	const meta = await readAll('meta');
	const rows = meta.filter((r) => r.k.startsWith(DAMAGED));
	if (rows.length === 0) {
		// After the move nothing left here means that there was nothing, or that the user is done with it.
		if (readMarker(meta.find((r) => r.k === MARKER)?.v)?.verified) return [];
		const old = convert(readOldTexts(), Date.now());
		return [...old.damaged].map(([key, text]) => ({ key, text }));
	}
	return damagedKeys(rows.map((r) => r.k)).map((key) => ({
		key,
		text: rows
			.filter((r) => r.k === DAMAGED + key || r.k.startsWith(`${DAMAGED}${key}#`))
			.map((r) => JSON.parse(r.v) as string)
			.join('')
	}));
}

/** Drops the damaged text once the user has exported it or does not want it. */
export async function forgetDamaged(): Promise<void> {
	const rows = (await readAll('meta')).filter((r) => r.k.startsWith(DAMAGED));
	if (rows.length > 0) await Store.write({ ops: rows.map((r) => ({ ns: 'meta', k: r.k, v: null })) });
}

/** For "Erase everything": the safety copies go at once instead of after 14 days. */
export function eraseOldCopies(): void {
	removeOld(ALL_KEYS);
}
