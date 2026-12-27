// Home's last pins, so that the app opens with something to see. Losing them costs nothing.
import { Store, type Op } from '../native/index.ts';
import type { Pin } from '../api/types.ts';
import type { FeedSnapshot } from './contracts.ts';
import { attempt, readAll, serial } from './db.ts';
import type { SaveResult } from './model.ts';

const PIN_LIMIT = 500;
// Android refuses to read a database row above about 2 MB.
const PER_ROW = 50;
const partKey = (i: number) => `pins:${String(i).padStart(2, '0')}`;

export function load(): Promise<FeedSnapshot | null> {
	return serial(async () => {
		try {
			const rows = new Map((await readAll('feed')).map((r) => [r.k, r.v]));
			const { sourceKeys, at, parts } = JSON.parse(rows.get('head') ?? 'null') as {
				sourceKeys: string[]; at: number; parts: number;
			};
			const pins = Array.from({ length: parts }, (_, i) => JSON.parse(rows.get(partKey(i))!) as Pin[]).flat();
			return Array.isArray(sourceKeys) && typeof at === 'number' ? { pins, sourceKeys, at } : null;
		} catch {
			return null;
		}
	});
}

export function save({ pins, sourceKeys, at }: FeedSnapshot): Promise<SaveResult> {
	const kept = pins.slice(0, PIN_LIMIT);
	const parts = Math.ceil(kept.length / PER_ROW);
	const ops: Op[] = [{ ns: 'feed', k: 'head', v: JSON.stringify({ sourceKeys, at, parts }) }];
	for (let i = 0; i < PIN_LIMIT / PER_ROW; i++) {
		const part = kept.slice(i * PER_ROW, (i + 1) * PER_ROW);
		ops.push({ ns: 'feed', k: partKey(i), v: part.length > 0 ? JSON.stringify(part) : null });
	}
	return serial(() => attempt(() => Store.write({ ops })));
}

/** The pins only. Where each topic goes on stays. */
export function forgetPins(): Promise<SaveResult> {
	const keys = ['head', ...Array.from({ length: PIN_LIMIT / PER_ROW }, (_, i) => partKey(i))];
	return serial(() => attempt(() => Store.write({ ops: keys.map((k) => ({ ns: 'feed', k, v: null })) })));
}

/** The page each topic begins with at the next start. No more than that: see feed/places.ts. */
export function loadPages(): Promise<Record<string, number>> {
	return serial(async () => {
		try {
			const row = (await readAll('feed')).find((r) => r.k === 'pages');
			const found = Object.entries(JSON.parse(row?.v ?? '{}') as Record<string, unknown>);
			return Object.fromEntries(found.filter((e): e is [string, number] => Number.isSafeInteger(e[1]) && (e[1] as number) > 0));
		} catch {
			return {};
		}
	});
}
export function savePages(pages: Record<string, number>): Promise<SaveResult> {
	return serial(() => attempt(() => Store.write({ ops: [{ ns: 'feed', k: 'pages', v: JSON.stringify(pages) }] })));
}

export function clear(): Promise<SaveResult> {
	return serial(() => attempt(() => Store.clear({ ns: ['feed'] })));
}
