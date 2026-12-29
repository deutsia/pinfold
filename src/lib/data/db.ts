// The one place that talks to the store. Every change is queued, written, and only then shown.
import { codeOf, Store, type Ns, type Op, type Row } from '../native/index.ts';
import type { SaveResult } from './model.ts';

/** Ops to write, and what to do in memory once they are on disk. */
export interface Change {
	ops: Op[];
	apply(): void;
}

export const OK: SaveResult = { ok: true };

let tail: Promise<unknown> = Promise.resolve();

/** Runs jobs one after another, so each one starts from what the last one saved. Never nest calls. */
export function serial<T>(job: () => Promise<T>): Promise<T> {
	const run = tail.then(job);
	tail = run.catch(() => {});
	return run;
}

export async function readAll(ns: Ns): Promise<Row[]> {
	const all: Row[] = [];
	let after: string | undefined;
	for (;;) {
		const { rows } = await Store.read({ ns, after, limit: 500 });
		if (rows.length === 0) return all;
		all.push(...rows);
		after = rows[rows.length - 1].k;
	}
}

/** Android's memory does not hold a whole library in one message. */
const PART = 1_000_000;

function write(ops: Op[]): Promise<void> {
	const all: Op[][] = [[]];
	let size = 0;
	for (const op of ops) {
		if (size > PART) {
			all.push([]);
			size = 0;
		}
		all[all.length - 1].push(op);
		size += op.k.length + (op.v?.length ?? 0);
	}
	return all.length === 1 ? Store.write({ ops }) : writeParts(all);
}

async function writeParts(all: Op[][]): Promise<void> {
	for (const [part, ops] of all.entries()) await Store.write({ ops, part, parts: all.length });
}

export async function commit(changes: Change[]): Promise<void> {
	const ops = changes.flatMap((c) => c.ops);
	if (ops.length > 0) {
		try {
			await write(ops);
		} catch (e) {
			if (codeOf(e) !== 'STORAGE_FULL') throw e;
			// The feed copy can be loaded again; what the user saves cannot.
			await Store.clear({ ns: ['feed'] }).catch(() => Promise.reject(e));
			await write(ops);
		}
	}
	for (const c of changes) c.apply();
}

export async function attempt(job: () => Promise<void>): Promise<SaveResult> {
	try {
		await job();
		return OK;
	} catch (e) {
		return { ok: false, reason: codeOf(e) === 'STORAGE_FULL' ? 'full' : 'error' };
	}
}

/** Queues a change that is planned from the newest saved state. */
export function save(tables: { load(): Promise<void> }[], plan: () => Change[]): Promise<SaveResult> {
	return serial(() =>
		attempt(async () => {
			await Promise.all(tables.map((t) => t.load()));
			await commit(plan());
		})
	);
}
