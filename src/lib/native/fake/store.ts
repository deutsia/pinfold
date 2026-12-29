import type { Ns, Op, StorePlugin } from '../store.ts';
import { nativeError, readSeed, type FakeControl } from './control.ts';

const ALL: Ns[] = ['pin', 'collection', 'follow', 'hidden', 'recent', 'history', 'feed', 'setting', 'meta'];

function createFakeStore() {
	const tables = new Map<Ns, Map<string, string>>();

	function apply(ops: Op[]) {
		for (const { ns, k, v } of ops) {
			const table = tables.get(ns);
			if (!table) throw nativeError('STORAGE_ERROR');
			if (v === null) table.delete(k);
			else table.set(k, v);
		}
	}

	const control: FakeControl['store'] & { reset(): void } = {
		failWrites: null,
		failReads: null,
		writeWaits: null,
		dump: () =>
			Object.fromEntries(ALL.map((ns) => [ns, Object.fromEntries(tables.get(ns)!)])) as ReturnType<
				FakeControl['store']['dump']
			>,
		reset() {
			control.failWrites = control.failReads = control.writeWaits = null;
			for (const ns of ALL) tables.set(ns, new Map());
			apply(readSeed().store ?? []);
		}
	};
	control.reset();

	const held: Op[][] = [];
	const plugin: StorePlugin = {
		async read({ ns, after, limit = 500 }) {
			if (control.failReads) throw nativeError(control.failReads);
			const table = tables.get(ns);
			if (!table) throw nativeError('STORAGE_ERROR');
			const keys = [...table.keys()].filter((k) => after === undefined || k > after).sort();
			return { rows: keys.slice(0, limit).map((k) => ({ k, v: table.get(k)! })) };
		},
		async write({ ops, part = 0, parts = 1 }) {
			if (part === 0) held.length = 0;
			held.push(ops);
			if (held.length !== part + 1) throw nativeError('STORAGE_ERROR');
			if (part + 1 < parts) return;
			ops = held.splice(0).flat();
			if (control.writeWaits) await control.writeWaits;
			if (control.failWrites) throw nativeError(control.failWrites);
			if (ops.some((o) => !tables.has(o.ns))) throw nativeError('STORAGE_ERROR');
			apply(ops);
		},
		async clear({ ns }) {
			if (control.failWrites) throw nativeError(control.failWrites);
			for (const n of ns) tables.get(n)?.clear();
		},
		async size() {
			let bytes = 0;
			for (const table of tables.values()) for (const [k, v] of table) bytes += k.length + v.length;
			return { bytes };
		}
	};
	return { plugin, control };
}

const store = /* @__PURE__ */ createFakeStore();
export const fakeStore = /* @__PURE__ */ (() => store.plugin)();
export const storeControl = /* @__PURE__ */ (() => store.control)();
