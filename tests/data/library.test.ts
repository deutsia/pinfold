import { beforeEach, expect, test } from 'vitest';
import { boot, pin, started, type App } from './helpers.ts';

let app: App;
beforeEach(async () => {
	app = await started();
});
const ids = (a = app) => a.library.pins.map((s) => s.pin.id);
const group = (id: string, a = app) => a.library.collections.find((c) => c.id === id)!;
const FULL = { ok: false, reason: 'full' };

test('saved pins and collections survive a restart, newest first', async () => {
	for (const n of [1, 2, 3]) expect(await app.library.save(pin(n))).toEqual({ ok: true });
	const { id, result } = await app.library.createCollection('  Garden ', [pin(4), pin(2), pin(4)]);
	expect(result).toEqual({ ok: true });
	await app.library.save(pin(5), id);
	const { id: second } = await app.library.createCollection('Later');
	const next = await app.restart();
	expect(next.library.ready).toBe(true);
	expect(ids(next)).toEqual(['1005', '1004', '1003', '1002', '1001']);
	expect(ids(next)).toEqual(ids());
	expect(next.library.collections.map((c) => c.id)).toEqual([second, id]);
	expect(group(id, next)).toEqual(group(id));
	expect(group(id, next)).toMatchObject({ name: 'Garden', pinIds: ['1005', '1004', '1002'] });
	expect(next.library.get('1002')).toEqual(pin(2));
	expect(next.library.inCollections('1002').map((c) => c.id)).toEqual([id]);
	expect(next.library.get('9')).toBeNull();
});

test('a failing store never shows a pin as saved', async () => {
	const { id } = await app.library.createCollection('A', [pin(1)]);
	const before = app.saved();
	for (const [code, reason] of [['STORAGE_FULL', 'full'], ['STORAGE_ERROR', 'error']] as const) {
		app.fakes.store.failWrites = code;
		const no = { ok: false, reason };
		expect(await app.library.save(pin(2))).toEqual(no);
		expect(await app.library.save(pin(2), id)).toEqual(no);
		expect((await app.library.createCollection('B', [pin(3)])).result).toEqual(no);
		expect(await app.library.renameCollection(id, 'C')).toEqual(no);
		for (const failed of [
			await app.library.remove(['1001']),
			await app.library.deleteCollection(id),
			await app.library.deleteCollection(id, true),
			await app.library.addToCollection(id, [pin(2)]),
			await app.library.removeFromCollection(id, ['1001'])
		]) {
			expect(failed.result).toEqual(no);
			app.fakes.store.failWrites = null;
			expect(await failed.undo()).toEqual({ ok: true });
			app.fakes.store.failWrites = code;
		}
		expect(app.library.isSaved('1002')).toBe(false);
		expect(ids()).toEqual(['1001']);
		expect(app.library.collections).toHaveLength(1);
		expect(group(id)).toMatchObject({ name: 'A', pinIds: ['1001'] });
	}
	expect(app.saved()).toEqual(before);
});

test('nothing is overwritten when the saved data could not be read', async () => {
	await app.library.save(pin(1));
	const store = app.saved();
	const fresh = await boot({ store });
	fresh.fakes.store.failReads = 'STORAGE_ERROR';
	expect(await fresh.loadData()).toEqual({ ok: false, reason: 'error' });
	expect(fresh.library.ready).toBe(false);
	expect(await fresh.library.save(pin(2))).toEqual({ ok: false, reason: 'error' });
	expect(() => fresh.backup.exportAll()).toThrow('not-ready');
	fresh.fakes.store.failReads = null;
	expect(await fresh.loadData()).toEqual({ ok: true });
	expect(ids(fresh)).toEqual(['1001']);
});

test('saving the same pin twice or at the same moment gives one pin', async () => {
	const { id } = await app.library.createCollection('A');
	await Promise.all([1, 1, 2, 1].map((n) => app.library.save(pin(n), id)));
	expect(ids()).toEqual(['1002', '1001']);
	expect(group(id).pinIds).toEqual(['1002', '1001']);
	const rank = app.library.pins[1].rank;
	await app.library.save(pin(1, { title: 'Again' }));
	expect(app.library.pins[1]).toMatchObject({ rank, pin: { title: 'Pin 1' } });
	expect(new Set(app.library.pins.map((s) => s.rank)).size).toBe(2);
});

test('saving a pin again repairs a lost picture', async () => {
	await app.library.save(pin(1, { image: { sizes: [{ url: '', w: 0, h: 0 }], original: null } }));
	await app.library.save(pin(2));
	await app.library.save(pin(1));
	expect(app.library.get('1001')).toEqual(pin(1));
	expect(ids()).toEqual(['1002', '1001']);
});

test('undo puts a removed pin back in its place and keeps later changes', async () => {
	const { id: a } = await app.library.createCollection('A', [1, 2, 3, 4].map((n) => pin(n)));
	const { id: b } = await app.library.createCollection('B', [pin(2)]);
	const { undo, result } = await app.library.remove(['1002']);
	expect(result).toEqual({ ok: true });
	expect(app.library.isSaved('1002')).toBe(false);
	expect(group(a).pinIds).toEqual(['1001', '1003', '1004']);
	expect(group(b).pinIds).toEqual([]);
	await app.library.save(pin(5), a);
	await app.library.deleteCollection(b);
	expect(await undo()).toEqual({ ok: true });
	expect(await undo()).toEqual({ ok: true });
	expect(ids()).toEqual(['1005', '1001', '1002', '1003', '1004']);
	expect(group(a).pinIds).toEqual(['1005', '1001', '1002', '1003', '1004']);
	expect(ids(await app.restart())).toEqual(ids());
});

test('undo of a failed undo reports it and changes nothing', async () => {
	await app.library.save(pin(1));
	const { undo } = await app.library.remove(['1001']);
	app.fakes.store.failWrites = 'STORAGE_FULL';
	expect(await undo()).toEqual(FULL);
	expect(app.library.isSaved('1001')).toBe(false);
	app.fakes.store.failWrites = null;
	expect(await undo()).toEqual({ ok: true });
	expect(app.library.isSaved('1001')).toBe(true);
});

test('deleting a collection keeps its pins; undo brings it back in place', async () => {
	const { id: a } = await app.library.createCollection('A', [pin(1), pin(2)]);
	const { id: b } = await app.library.createCollection('B');
	const { undo } = await app.library.deleteCollection(a);
	expect(ids()).toEqual(['1001', '1002']);
	expect(app.library.collections.map((c) => c.id)).toEqual([b]);
	await undo();
	expect(app.library.collections.map((c) => c.id)).toEqual([b, a]);
	expect(group(a).pinIds).toEqual(['1001', '1002']);
});

test('removing from a collection keeps the pins saved; undo restores the order', async () => {
	const { id } = await app.library.createCollection('A', [1, 2, 3, 4, 5].map((n) => pin(n)));
	const { undo } = await app.library.removeFromCollection(id, ['1001', '1002', '1004']);
	expect(group(id).pinIds).toEqual(['1003', '1005']);
	expect(app.library.pins).toHaveLength(5);
	await app.library.remove(['1004']);
	await undo();
	expect(group(id).pinIds).toEqual(['1001', '1002', '1003', '1005']);
});

test('what returns goes behind its nearest neighbour from before that is still there, else in front of the next one', () => {
	const slow = (now: string[], before: string[], gone: Set<string>) => {
		const result = [...now];
		before.forEach((id, i) => {
			if (!gone.has(id) || result.includes(id)) return;
			const previous = before.slice(0, i).findLast((p) => result.includes(p));
			const next = before.slice(i + 1).find((p) => result.includes(p));
			result.splice(previous ? result.indexOf(previous) + 1 : next ? result.indexOf(next) : result.length, 0, id);
		});
		return result;
	};
	let n = 1;
	const random = (max: number) => (n = (n * 48_271) % 2_147_483_647) % max;
	const some = (from: string, share: number) =>
		[...from].filter(() => random(10) < share).map((id) => ({ id, at: random(1000) })).sort((a, b) => a.at - b.at).map((x) => x.id);
	for (let i = 0; i < 3000; i++) {
		const [now, before, gone] = [some('abcdefghij', random(10)), some('abcdefgh', 8), new Set(some('abcdefgh', 6))];
		expect(app.putBack(now, before, gone)).toEqual(slow(now, before, gone));
	}
});

test('many pictures return without a wait', () => {
	const all = Array.from({ length: 20_000 }, (_, i) => String(i));
	const start = performance.now();
	expect(app.putBack([], all, new Set(all))).toEqual(all);
	expect(performance.now() - start).toBeLessThan(500);
});

test('a board fills its collection in the order of the board, below what is saved in the meantime', async () => {
	await app.library.save(pin(2));
	const { id } = await app.library.createForBoard('Board', { id: '9', total: 4 });
	const step = (read: number, more = {}) => ({ ...group(id).board!, read, cursor: `p${read}`, ...more });
	await app.library.fillFromBoard(id, [pin(1), pin(2)], step(2));
	await app.library.save(pin(9), id);
	await app.library.remove(['1001']);
	await app.library.fillFromBoard(id, [pin(3), pin(4)], step(4, { done: true }));
	expect(group(id).pinIds).toEqual(['1009', '1002', '1003', '1004']);
	expect(ids()).toEqual(['1009', '1003', '1004', '1002']);
	const next = await app.restart();
	expect(group(id, next)).toEqual(group(id));
	expect(group(id, next).board).toMatchObject({ id: '9', total: 4, read: 4, done: true });
	// No file says where it came from.
	expect(app.backup.exportAll().join('')).not.toContain('"board":{"id":"9"');

	const board = group(id).board!;
	await app.library.deleteCollection(id);
	expect(await app.library.fillFromBoard(id, [pin(5)], board)).toEqual({ ok: true });
	expect(app.library.isSaved('1005')).toBe(false);
});

test('names and unknown collections', async () => {
	const { id } = await app.library.createCollection('A');
	expect(await app.library.renameCollection(id, ` ${'x'.repeat(150)}`)).toEqual({ ok: true });
	expect(group(id).name).toBe('x'.repeat(100));
	const refused = { ok: false, reason: 'error' };
	expect(await app.library.renameCollection(id, '  ')).toEqual(refused);
	expect((await app.library.createCollection('', [pin(1)])).result).toEqual(refused);
	expect(await app.library.save(pin(1), 'nope')).toEqual(refused);
	expect(app.library.pins).toEqual([]);
});

test('a full store gives up the feed copy before it refuses a save', async () => {
	await app.feed.save({ pins: [pin(1)], sourceKeys: ['topic:a'], at: 1 });
	const write = app.Store.write;
	let refused = 0;
	app.Store.write = async (o) => {
		if ((await app.Store.read({ ns: 'feed' })).rows.length > 0) {
			refused++;
			throw Object.assign(new Error(), { code: 'STORAGE_FULL' });
		}
		return write(o);
	};
	expect(await app.library.save(pin(2))).toEqual({ ok: true });
	expect(refused).toBe(1);
	expect(await app.feed.load()).toBeNull();
});

test('a damaged row is not shown and not deleted', async () => {
	await app.library.createCollection('A', [pin(1), pin(2)]);
	const store = app.saved().map((op) => (op.ns === 'pin' && op.k === '1001' ? { ...op, v: '{"order":1,"val' } : op));
	const next = await started({ store });
	expect(ids(next)).toEqual(['1002']);
	expect(next.library.collections[0].pinIds).toEqual(['1002']);
	await next.library.save(pin(3));
	expect(next.fakes.store.dump().pin['1001']).toBe('{"order":1,"val');
});
