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

export function clear(): Promise<SaveResult> {
	return serial(() => attempt(() => Store.clear({ ns: ['feed'] })));
}
