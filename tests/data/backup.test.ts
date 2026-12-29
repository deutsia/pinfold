import { beforeEach, expect, test, vi } from 'vitest';
import { boot, hex, pin, pinUrl, started, type App } from './helpers.ts';

let app: App;
beforeEach(async () => {
	app = await started();
});
const ids = (a = app) => a.library.pins.map((s) => s.pin.id);
const file = (body: object) => JSON.stringify({ app: 'pinfold', format: 2, kind: 'backup', ...body });
const problem = (text: string) => {
	try {
		app.backup.readBackup(text);
		return null;
	} catch (e) {
		return (e as { problem: string }).problem;
	}
};
/** Reads one pin through a collection file. */
const readPin = (raw: object) =>
	app.backup.readBackup(file({ kind: 'collection', name: 'A', pins: [raw] })).data.pins[0]?.pin ?? null;

async function filled() {
	const { followTopic, followPerson } = app.followKit;
	await app.library.createCollection('Garden', [1, 2, 3].map((n) => pin(n)));
	await app.library.save(pin(4, {
		slides: [pin(4).image, pin(5).image],
		gif: { url: pinUrl(4, 'originals').replace('.jpg', '.gif'), w: 1, h: 2 },
		video: { url: 'https://v1.pinimg.com/videos/mc/720p/a.mp4', type: 'mp4', durationMs: 9, w: 3, h: 4 },
		link: 'https://example.com/x', board: { id: '7', name: 'B', username: 'bob', slug: 'wälder' }, tags: ['a']
	}));
	await app.library.save(pin(5, { image: { sizes: [{ url: '', w: 0, h: 0 }], original: null } }));
	await app.library.createCollection('Later', [pin(1)]);
	await app.follows.replaceAll([followTopic({ id: '9', name: 'Cats' }, 1), followPerson({ username: 'ann', name: 'Ann', avatar: null }, 2)]);
	await app.hidden.hidePin(pin(8));
	await app.hidden.hidePerson({ username: 'eve', name: 'Eve', avatar: null });
	await app.settings.set({ accent: 'sea', history: 'keep', hideAi: true, askBeforeOpening: false });
	await app.history.add(pin(20));
}

test('a full backup restores everything on another phone, and twice changes nothing', async () => {
	await filled();
	const text = app.backup.exportAll().join('');
	expect(text).not.toContain('"1020"');
	const other = await started();
	const preview = other.backup.readBackup(text);
	expect(preview).toMatchObject({
		kind: 'backup', rejected: 0,
		counts: { pins: 5, newPins: 5, collections: 2, follows: 2, hiddenPins: 1, hiddenPeople: 1 }
	});
	expect(other.library.pins).toEqual([]);
	expect(await other.backup.applyBackup(preview)).toEqual({ ok: true });
	const same = (a: App) => {
		expect(a.library.pins.map((s) => s.pin)).toEqual(app.library.pins.map((s) => s.pin));
		expect(a.library.collections).toEqual(app.library.collections);
		expect(a.follows.list).toEqual(app.follows.list);
		expect(a.hidden.pins).toEqual(app.hidden.pins);
		expect(a.hidden.people).toEqual(app.hidden.people);
	};
	same(other);
	expect(other.settings.current).toMatchObject({ accent: 'sea', hideAi: true, history: 'off', askBeforeOpening: true });
	const saved = other.saved();
	expect(await other.backup.applyBackup(other.backup.readBackup(text))).toEqual({ ok: true });
	expect(other.saved()).toEqual(saved);
	same(await other.restart());
});

test('pictures without a known date have none on another phone either, and the others keep theirs', async () => {
	const day = Date.UTC(2026, 9, 15);
	const row = (n: number, order: number) => ({ ns: 'pin' as const, k: pin(n).id, v: JSON.stringify({ order, value: pin(n) }) });
	const marker = { ns: 'meta' as const, k: 'migration', v: JSON.stringify({ at: day, verified: true, top: day }) };
	// The last one was saved before the move, a moment before the rank of the oldest that was moved.
	const old = await boot({ store: [marker, row(1, day + 5000), row(2, day), row(3, day - 1), row(4, day - 2), row(5, day - 70_000)] });
	await old.migrate.migrate();
	await old.loadData();
	const dates = (a: App) => a.library.pins.map((s) => [s.pin.id, a.savedAt(s.rank)]);
	const right = [['1001', day + 5000], ['1002', null], ['1003', null], ['1004', null], ['1005', day - 70_000]];
	expect(dates(old)).toEqual(right);

	const restored = async (from: App) => {
		const other = await started();
		expect(await other.backup.applyBackup(other.backup.readBackup(from.backup.exportAll().join('')))).toEqual({ ok: true });
		return other.restart();
	};
	const second = await restored(old);
	expect(dates(second)).toEqual(right);
	expect(dates(await restored(second))).toEqual(right);
	await second.library.save(pin(6));
	expect(second.savedAt(second.library.pins[0].rank)).toBeGreaterThan(day + 5000);
	expect(second.library.pins[0].pin.id).toBe('1006');
});

test('pictures of a backup with ranks ahead of the clock keep their order, with and without a date', async () => {
	const ahead = Date.now() + 1e9;
	const ranks = [ahead + 0.5, ahead, ahead - 0.5, ahead - 1];
	expect(await app.backup.applyBackup(app.backup.readBackup(file({ pins: ranks.map((rank, n) => ({ pin: pin(n), rank })) })))).toEqual({ ok: true });
	expect(ids()).toEqual([0, 1, 2, 3].map((n) => pin(n).id));
	expect(app.library.pins.map((s) => app.savedAt(s.rank) === null)).toEqual([true, false, true, false]);
	await app.library.save(pin(9));
	expect(ids()[0]).toBe(pin(9).id);
	expect(app.savedAt(app.library.pins[0].rank)).not.toBeNull();
});

test('a backup adds to what is there; a failing store changes nothing', async () => {
	await filled();
	const text = app.backup.exportAll().join('');
	const garden = app.library.collections[1];
	const other = await started();
	await other.library.save(pin(3, { title: 'Mine' }));
	await other.library.save(pin(9));
	const preview = other.backup.readBackup(text);
	expect(preview.counts.newPins).toBe(4);
	other.fakes.store.failWrites = 'STORAGE_FULL';
	expect(await other.backup.applyBackup(preview)).toEqual({ ok: false, reason: 'full' });
	expect(ids(other)).toEqual(['1009', '1003']);
	expect([other.library.collections, other.follows.list, other.hidden.pins]).toEqual([[], [], []]);
	other.fakes.store.failWrites = null;
	await other.backup.applyBackup(preview);
	expect(ids(other).sort()).toEqual(['1001', '1002', '1003', '1004', '1005', '1009']);
	expect(other.library.get('1003')?.title).toBe('Mine');

	await other.library.removeFromCollection(garden.id, ['1002']);
	await other.library.renameCollection(garden.id, 'My garden');
	await other.backup.applyBackup(preview);
	expect(other.library.collections.find((c) => c.id === garden.id)).toMatchObject({ name: 'My garden', pinIds: ['1001', '1003', '1002'] });
	await other.library.save(pin(30));
	expect(ids(other)[0]).toBe('1030');
});

test('a collection file: new collection on top, once per preview', async () => {
	const { id } = await app.library.createCollection('Garden / 2', [pin(1), pin(2)]);
	const text = app.backup.exportCollection(id);
	const other = await started();
	await other.library.save(pin(2));
	const preview = other.backup.readBackup(text);
	expect(preview).toMatchObject({ kind: 'collection', name: 'Garden / 2', counts: { pins: 2, newPins: 1, collections: 1 } });
	await other.backup.applyBackup(preview);
	await other.backup.applyBackup(preview);
	expect(ids(other)).toEqual(['1001', '1002']);
	expect(other.library.collections).toHaveLength(1);
	expect(other.library.collections[0]).toMatchObject({ name: 'Garden / 2', pinIds: ['1001', '1002'] });
	expect(app.backup.fileName('Garden / 2')).toBe('Garden-2.pinfold.json');
	expect(app.backup.fileName('../..')).toBe('collection.pinfold.json');
	expect(app.backup.fileName()).toMatch(/^pinfold-backup-\d{4}-\d\d-\d\d\.pinfold\.json$/);
	expect(() => app.backup.exportCollection('nope')).toThrow('not-found');
});

test('limits', async () => {
	const many = (n: number) => Array.from({ length: n }, (_, i) => pin(i));
	expect(app.backup.readBackup(file({ kind: 'collection', name: 'x', pins: many(3000) })).counts.pins).toBe(3000);
	expect(problem(file({ kind: 'collection', name: 'x', pins: many(3001) }))).toBe('too-many');
	expect(problem(file({ kind: 'collection', name: 'x', pins: [], pad: 'ä'.repeat(6_100_000) }))).toBe('too-large');
	expect(problem(file({ pins: many(50_001).map((p) => ({ pin: p, rank: 1 })) }))).toBe('too-many');
	expect(problem(' '.repeat(50_000_001))).toBe('too-large');
	const { id } = await app.library.createCollection('Big', many(3001));
	expect(() => app.backup.exportCollection(id)).toThrow('too-many');
	expect(app.backup.readBackup(app.backup.exportAll().join('')).counts.pins).toBe(3001);
});

test('a library of more than 20,000 pictures can be backed up and comes back', async () => {
	const all = Array.from({ length: 20_001 }, (_, i) => pin(i));
	await app.library.createCollection('All', all);
	const pieces = app.backup.exportAll();
	// Android's memory does not hold all of it in one message.
	expect(Math.max(...pieces.map((p) => p.length))).toBeLessThan(1_100_000);
	const text = pieces.join('');
	const other = await started();
	const written = vi.spyOn(other.Store, 'write');
	expect(await other.backup.applyBackup(other.backup.readBackup(text))).toEqual({ ok: true });
	expect(Math.max(...written.mock.calls.map(([o]) => JSON.stringify(o.ops).length))).toBeLessThan(2_000_000);
	expect(ids(other)).toEqual(ids(app));
	expect(other.library.collections[0].pinIds).toHaveLength(20_001);
	expect(ids(await other.restart())).toHaveLength(20_001);
});

test('other files are refused with the reason', () => {
	for (const text of ['', 'hello', '[]', 'null', '{}', '{"app":"other","format":2}', file({ kind: 'x' }), file({ format: 1 })]) {
		expect(problem(text)).toBe('not-pinfold');
	}
	expect(problem(file({ format: 3 }))).toBe('newer');
	expect(app.backup.readBackup(`\uFEFF${file({})}`).counts.pins).toBe(0);
});

test('pins from a file are rebuilt from known keys and safe values', () => {
	const bad = readPin({
		...pin(1), extra: 1, __proto__x: 1, title: 'x'.repeat(6000), description: 5,
		image: { sizes: [{ url: pinUrl(1), w: -1, h: 'x', onload: 'x' }, { url: 'https://evil.example/i.pinimg.com/a.jpg' }], original: { url: 'http://i.pinimg.com/a.jpg' } },
		slides: [{ sizes: [{ url: 'https://evil.example/a.jpg' }] }, pin(1).image],
		gif: { url: 'https://i.pinimg.com.evil.example/a.gif' },
		video: { url: 'https://v1.pinimg.com@evil.example/a.mp4', type: 'mp4' },
		color: 'red;background:url(https://evil.example)', link: 'javascript:alert(1)',
		board: { username: '../x', slug: 'a' }, author: { username: 'a/../b' }, tags: ['ok', 5, ''], aiMarked: 'yes'
	})!;
	expect(bad).toEqual({
		...pin(1), title: 'x'.repeat(5000), image: { sizes: [{ url: pinUrl(1), w: 0, h: 0 }], original: null },
		color: '#808080', author: null, tags: ['ok']
	});
	expect(readPin({ ...pin(1), video: { url: 'https://v1.pinimg.com/a/../b.mp4', type: 'mp4' } })?.video).toBeNull();
	expect(readPin({ ...pin(1), link: 'http://192.168.0.1/' })?.link).toBeNull();
});

test('ids and pictures decide whether a pin is taken', () => {
	for (const id of ['1', 'e1_AfqPShxisMQZ6ysjvahN', `img_${hex(1)}`, `old_${hex(1).slice(16)}`]) expect(readPin({ ...pin(1), id })?.id).toBe(id);
	for (const id of ['', '1'.repeat(26), 'e1_short', 'img_1', '../1', 5, null, 'cats']) expect(readPin({ ...pin(1), id })).toBeNull();
	const foreign = { sizes: [{ url: 'https://evil.example/a.jpg', w: 1, h: 1 }], original: null };
	expect(readPin({ ...pin(1), image: foreign })).toBeNull();
	const mixed = app.backup.readBackup(file({ kind: 'collection', name: ` ${'n'.repeat(200)}`, pins: [pin(1), pin(1), null, { ...pin(2), id: 'x' }] }));
	expect(mixed).toMatchObject({ name: 'n'.repeat(100), rejected: 2, counts: { pins: 1 } });
	expect(app.backup.readBackup(file({ kind: 'collection', pins: 'x' })).name).toBe('Shared collection');
});

test('a hostile backup cannot smuggle in keys, settings or unknown pins', async () => {
	const preview = app.backup.readBackup(file({
		pins: [{ pin: pin(1), rank: 1e300 }, { pin: pin(2), rank: 'x' }, pin(3)],
		collections: [{ id: '../x', name: 7, pinIds: ['1001', '1001', '999', null], createdAt: 'x' }, 5],
		follows: [{ kind: 'topic', key: 'person:ann', topic: { id: 'x', name: 'Cats' } }, { kind: 'board', board: {} }, { kind: 'x' }, null],
		hiddenPeople: [{ username: 'a b' }, { username: 'eve' }, { username: 'EVE' }],
		settings: { theme: 'pink', accent: 'sea', askBeforeOpening: false, history: 'keep', onboarded: true }
	}));
	expect(preview).toMatchObject({ rejected: 6, counts: { pins: 2, collections: 1, follows: 1, hiddenPeople: 1 } });
	expect(preview.data.settings).toEqual({ accent: 'sea' });
	expect(preview.data.follows[0]).toMatchObject({ key: 'topic:cats', topic: { id: null, name: 'Cats' } });
	expect(preview.data.collections[0]).toMatchObject({ name: 'Untitled', pinIds: ['1001'] });
	await app.backup.applyBackup(preview);
	await app.library.save(pin(9));
	expect(ids()).toEqual(['1009', '1001', '1002']);
});

test('the old subscriptions export is still accepted', async () => {
	await app.follows.toggle(app.followKit.followTopic({ id: '9', name: 'cats' }));
	const preview = app.backup.readBackup(JSON.stringify({
		version: 1,
		users: [{ username: 'ann', fullName: 'Ann', addedAt: 1 }, { username: '../x' }],
		topics: [{ query: 'Cats', addedAt: 2 }, { query: 'dogs', addedAt: 3 }, {}],
		boards: [{ slug: 'bob/my-board', id: '5', name: 'My board', addedAt: 4 }],
		hiddenPinners: ['eve']
	}));
	expect(preview).toMatchObject({ kind: 'subscriptions', rejected: 2, counts: { follows: 4, hiddenPeople: 1, pins: 0 } });
	await app.backup.applyBackup(preview);
	expect(app.follows.list.map((f) => f.key)).toEqual(['topic:cats', 'person:ann', 'topic:dogs', 'board:bob/my-board']);
	expect(app.hidden.people.map((p) => p.username)).toEqual(['eve']);
});

const pack = (v: unknown) => btoa(JSON.stringify(v)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

test('old shares: JSON or packed, numeric ids only', () => {
	const read = app.legacy.readLegacyShare;
	const share = { n: 'Trip é?>', p: ['1', 2, '1', 'e1_AfqPShxisMQZ6ysjvahN', hex(1), null] };
	const wanted = { name: 'Trip é?>', ids: ['1', '2'], skipped: 3 };
	expect(read(` ${JSON.stringify(share)}\n`)).toEqual(wanted);
	expect(read(pack(share))).toEqual(wanted);
	expect(read(JSON.stringify({ n: '', p: Array.from({ length: 600 }, (_, i) => i) }))).toMatchObject({ name: 'Shared collection', skipped: 100 });
	for (const text of ['', 'abc', '{', '{"n":1,"p":[]}', '{"n":"a"}', 'null', '😀']) expect(read(text)).toBeNull();
});

test('incoming links are read by pattern and never act', () => {
	const read = app.legacy.parseIncoming;
	const code = (c: string) => ({ kind: 'legacy-code', code: c, url: `https://paste.rs/${c}` });
	expect(read('pinfold://import/aB3x')).toEqual(code('aB3x'));
	expect(read('PINFOLD://IMPORT/aB3x/')).toEqual(code('aB3x'));
	expect(read('https://paste.rs/aB3x.json')).toEqual(code('aB3x.json'));
	expect(read('Check out my Pinfold collage "A" (2 pins)\n\npinfold://import/aB3x\n\nOr paste this import code in Pinfold > Collages > Import: aB3x')).toEqual(code('aB3x'));
	expect(read('See pinfold://import/aB3x.')).toEqual(code('aB3x'));
	expect(read('https://www.pinterest.com/pin/123/')).toEqual({ kind: 'pinterest', target: { kind: 'pin', id: '123' } });
	expect(read(pack({ n: 'A', p: ['1'] }))).toEqual({ kind: 'legacy-share', share: { name: 'A', ids: ['1'], skipped: 0 } });
	for (const text of [
		'cats', '', 'pinfold://import/', 'pinfold://import/../x', 'pinfold://import/a/b', `pinfold://import/${'a'.repeat(33)}`,
		'pinfold://import/%2e%2e', 'pinfold://other/abc', 'https://paste.rs.evil.example/abc'
	]) expect(read(text)).toBeNull();
	expect(app.legacy.parseImportField(' aB3x ')).toEqual(code('aB3x'));
	expect(app.legacy.parseImportField('two words')).toBeNull();
	expect(app.fakes.router.requests).toEqual([]);
});
