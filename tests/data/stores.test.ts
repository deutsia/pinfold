import { beforeEach, expect, test, vi } from 'vitest';
import type { Follow } from '../../src/lib/data/model.ts';
import { boot, pin, started, type App } from './helpers.ts';

let app: App;
beforeEach(async () => {
	vi.useRealTimers();
	app = await started();
});
const disk = (ns: 'history' | 'recent' | 'hidden' | 'feed' | 'setting' | 'follow', a = app) =>
	Object.keys(a.fakes.store.dump()[ns]);
const viewed = (a = app) => a.history.entries.map((e) => e.pin.id);

test('history off writes nothing and shows nothing', async () => {
	const write = vi.spyOn(app.Store, 'write');
	expect(app.settings.current.history).toBe('off');
	expect(await app.history.add(pin(1))).toEqual({ ok: true });
	expect(write).not.toHaveBeenCalled();
	expect(viewed()).toEqual([]);
});

test('history session stays in memory', async () => {
	await app.history.setMode('session');
	const before = app.saved();
	await app.history.add(pin(1));
	await app.history.add(pin(2));
	await app.history.add(pin(1));
	expect(viewed()).toEqual(['1001', '1002']);
	const { undo } = await app.history.remove('1002');
	expect(viewed()).toEqual(['1001']);
	await undo();
	expect(viewed()).toEqual(['1001', '1002']);
	await app.history.remove('1002');
	expect(app.saved()).toEqual(before);
	expect(viewed(await app.restart())).toEqual([]);
});

test('Undo brings nothing back into a history that was turned off', async () => {
	await app.history.setMode('keep');
	await app.history.add(pin(1));
	const { undo } = await app.history.remove('1001');
	await app.history.setMode('off');
	await undo();
	expect(viewed()).toEqual([]);
	expect(disk('history')).toEqual([]);
});

test('Undo brings nothing back into a history that was cleared, and nothing older than it keeps', async () => {
	await app.history.setMode('keep');
	for (const n of [1, 2]) await app.history.add(pin(n));
	const first = await app.history.remove('1001');
	expect(first.possible()).toBe(true);
	await first.undo();
	expect(viewed()).toEqual(['1002', '1001']);
	const second = await app.history.remove('1001');
	await app.history.clear();
	expect(second.possible()).toBe(false);
	await second.undo();
	expect([viewed(), disk('history')]).toEqual([[], []]);

	vi.useFakeTimers({ now: Date.now() - 10 * 86_400_000, toFake: ['Date'] });
	await app.history.add(pin(3));
	vi.useRealTimers();
	const third = await app.history.remove('1003');
	await app.settings.set({ historyDays: 7 });
	await third.undo();
	expect(disk('history')).toEqual([]);
});

test('history keep survives a restart and leaves the disk when it is turned off', async () => {
	await app.history.setMode('keep');
	for (const n of [1, 2, 3, 1]) await app.history.add(pin(n));
	let next = await app.restart();
	expect(viewed(next)).toEqual(['1001', '1003', '1002']);
	await next.history.remove('1003');
	await next.history.setMode('session');
	expect(viewed(next)).toEqual(['1001', '1002']);
	expect(disk('history', next)).toEqual([]);
	await next.settings.set({ history: 'keep' });
	expect(disk('history', next)).toEqual(['1001', '1002']);
	await next.history.clear();
	expect(disk('history', next)).toEqual([]);
	await next.history.add(pin(4));
	next = await next.restart();
	expect(viewed(next)).toEqual(['1004']);
	await next.settings.set({ history: 'off' });
	expect([viewed(next), disk('history', next)]).toEqual([[], []]);
	await next.history.setMode('session');
	expect(viewed(next)).toEqual([]);
});

test('what leaves the history when it is cleared, turned off or kept for less can come back', async () => {
	await app.history.setMode('keep');
	vi.useFakeTimers({ now: Date.now() - 10 * 86_400_000, toFake: ['Date'] });
	await app.history.add(pin(1));
	vi.useRealTimers();
	await app.history.add(pin(2));

	const less = await app.history.keep({ history: 'keep', historyDays: 7 });
	expect([less.gone, viewed()]).toEqual([1, ['1002']]);
	await app.history.add(pin(3));
	expect(less.possible()).toBe(true);
	expect(await less.undo()).toEqual({ ok: true });
	expect([app.settings.current.historyDays, viewed(), disk('history').length]).toEqual([30, ['1003', '1002', '1001'], 3]);

	const off = await app.history.keep({ history: 'off' });
	expect([off.gone, viewed(), disk('history')]).toEqual([3, [], []]);
	await off.undo();
	expect(viewed(await app.restart())).toEqual(['1003', '1002', '1001']);
});

test('a later choice about the history wins over Undo', async () => {
	await app.history.setMode('keep');
	await app.history.add(pin(1));
	const cleared = await app.history.clear();
	expect([cleared.gone, disk('history')]).toEqual([1, []]);
	await app.history.keep({ history: 'off' });
	expect(cleared.possible()).toBe(false);
	await cleared.undo();
	expect([viewed(), disk('history')]).toEqual([[], []]);

	// Kept only until the app closes: Undo must not write it down.
	await app.history.setMode('session');
	await app.history.add(pin(2));
	const again = await app.history.clear();
	await again.undo();
	expect([viewed(), disk('history')]).toEqual([['1002'], []]);
});

test('Undo back to "until Pinfold closes" leaves nothing on disk', async () => {
	await app.history.setMode('keep');
	vi.useFakeTimers({ now: Date.now() - 10 * 86_400_000, toFake: ['Date'] });
	await app.history.add(pin(1));
	vi.useRealTimers();
	await app.history.add(pin(2));
	await app.history.keep({ history: 'session' });
	const less = await app.history.keep({ history: 'keep', historyDays: 7 });
	expect([less.gone, disk('history')]).toEqual([1, ['1002']]);
	await less.undo();
	expect([app.settings.current.history, viewed(), disk('history')]).toEqual(['session', ['1002', '1001'], []]);
});

test('two changes in a row can both be undone, the last one first', async () => {
	await app.history.setMode('keep');
	vi.useFakeTimers({ now: Date.now() - 10 * 86_400_000, toFake: ['Date'] });
	await app.history.add(pin(1));
	vi.useRealTimers();
	await app.history.add(pin(2));
	const less = await app.history.keep({ history: 'keep', historyDays: 7 });
	const cleared = await app.history.clear();
	expect([less.possible(), viewed()]).toEqual([false, []]);
	await cleared.undo();
	expect(less.possible()).toBe(true);
	await less.undo();
	expect([app.settings.current.historyDays, viewed(), disk('history')]).toEqual([30, ['1002', '1001'], ['1001', '1002']]);
});

test('turning the history off and on again brings nothing back, but Undo still does', async () => {
	await app.history.setMode('keep');
	vi.useFakeTimers({ now: Date.now() - 60_000, toFake: ['Date'] });
	await app.history.add(pin(1));
	vi.useRealTimers();
	const off = await app.history.keep({ history: 'off' });
	await app.history.keep({ history: 'keep', historyDays: 30 });
	expect([viewed(), disk('history'), off.possible()]).toEqual([[], [], true]);
	await app.history.add(pin(2));
	await off.undo();
	expect(viewed(await app.restart())).toEqual(['1002', '1001']);

	const again = await app.history.keep({ history: 'off' });
	await app.history.setMode('session');
	expect(again.possible()).toBe(false);
	await again.undo();
	expect([app.settings.current.history, viewed(), disk('history')]).toEqual(['session', [], []]);
});

test('history follows its limits, also at start', async () => {
	await app.settings.set({ history: 'keep', historyDays: 7 });
	vi.useFakeTimers({ now: Date.now() - 10 * 86_400_000, toFake: ['Date'] });
	await app.history.add(pin(1));
	vi.useRealTimers();
	await app.history.add(pin(2));
	expect(disk('history')).toEqual(['1002']);

	const at = Date.now();
	const rows = Array.from({ length: 1005 }, (_, i) => ({
		ns: 'history' as const, k: String(1000 + i), v: JSON.stringify({ order: at - i, value: pin(i) })
	}));
	const setting = (k: string, v: unknown) => ({ ns: 'setting' as const, k, v: JSON.stringify(v) });
	const next = await started({ store: [...rows, setting('history', 'keep'), setting('historyDays', 0)] });
	expect(viewed(next)).toHaveLength(1000);
	expect(disk('history', next)).toHaveLength(1000);
	await next.history.add(pin(5000));
	expect(viewed(next)).toHaveLength(1000);
	expect(viewed(next)[0]).toBe('6000');

	// Left over from a crash: the choice wins.
	const off = await started({ store: [...rows, setting('history', 'off')] });
	expect([viewed(off), disk('history', off)]).toEqual([[], []]);
	// A lost choice is no reason to delete.
	expect(disk('history', await started({ store: rows }))).toHaveLength(1005);
});

test('a failed history write or mode change is not shown', async () => {
	await app.history.setMode('keep');
	await app.history.add(pin(1));
	app.fakes.store.failWrites = 'STORAGE_FULL';
	const full = { ok: false, reason: 'full' };
	expect(await app.history.add(pin(2))).toEqual(full);
	expect(await app.history.setMode('off')).toEqual(full);
	expect(app.settings.current.history).toBe('keep');
	expect(viewed()).toEqual(['1001']);
});

test('recent searches: newest first, no repeats, at most 20, none when turned off', async () => {
	for (const q of ['cats', ' Dogs ', '  ', 'CATS']) await app.searches.add(q);
	expect(app.searches.list).toEqual(['CATS', 'Dogs']);
	for (let i = 0; i < 25; i++) await app.searches.add(`word ${i}`);
	let next = await app.restart();
	expect(next.searches.list).toHaveLength(20);
	expect(next.searches.list[0]).toBe('word 24');
	await next.searches.remove('Word 24');
	expect(next.searches.list[0]).toBe('word 23');
	await next.searches.clear();
	expect(disk('recent', next)).toEqual([]);
	await next.searches.add('birds');
	await next.settings.set({ recentSearches: false });
	await next.searches.add('cats');
	expect([next.searches.list, disk('recent', next)]).toEqual([[], []]);
});

test('a cleared list of searches comes back as a whole below what was searched for since, or not at all', async () => {
	const words = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => `word ${from + i}`);
	for (const q of words(0, 20).toReversed()) await app.searches.add(q);
	await app.searches.clear();
	await app.searches.add('WORD 3');
	await app.searches.add('new');
	app.fakes.store.failWrites = 'STORAGE_FULL';
	expect(await app.searches.putBack(words(0, 20))).toEqual({ ok: false, reason: 'full' });
	expect(app.searches.list).toEqual(['new', 'WORD 3']);
	app.fakes.store.failWrites = null;
	expect(await app.searches.putBack(words(0, 20))).toEqual({ ok: true });
	const right = ['new', 'WORD 3', ...words(0, 3), ...words(4, 19)];
	expect(app.searches.list).toEqual(right);
	expect((await app.restart()).searches.list).toEqual(right);
	await app.settings.set({ recentSearches: false });
	await app.searches.clear();
	expect((await app.searches.putBack(['cats'])).ok).toBe(false);
	expect(app.searches.list).toEqual([]);
});

test('settings: saved per key, unknown values refused', async () => {
	expect(await app.settings.set({ theme: 'black', accent: 'sea', lessData: true, tileSize: undefined })).toEqual({ ok: true });
	expect(disk('setting').sort()).toEqual(['accent', 'lessData', 'theme']);
	expect(await app.settings.set({ theme: 'pink' as never })).toEqual({ ok: false, reason: 'error' });
	const next = await app.restart();
	expect(next.settings.current).toEqual(app.settings.current);
	next.fakes.store.failWrites = 'STORAGE_ERROR';
	expect(await next.settings.set({ theme: 'light' })).toEqual({ ok: false, reason: 'error' });
	expect(next.settings.current.theme).toBe('black');

	const odd = await started({
		store: [
			{ ns: 'setting', k: 'theme', v: '"pink"' }, { ns: 'setting', k: 'accent', v: '{' },
			{ ns: 'setting', k: 'lessData', v: 'true' }, { ns: 'setting', k: '__proto__', v: '{"hideAi":false}' }
		]
	});
	expect(odd.settings.current).toEqual({ ...odd.settings.current, theme: 'system', accent: 'rose', lessData: true, hideAi: true });
	const chose = await started({ store: [{ ns: 'setting', k: 'hideAi', v: 'false' }] });
	expect(chose.settings.current.hideAi).toBe(false);
});

test('follows: toggle, order, one per key', async () => {
	const { followTopic, followBoard, followPerson, topicKey, boardKey, personKey } = app.followKit;
	const cats = followTopic({ id: '9', name: 'Cats' }, 1);
	const board = followBoard({ id: null, name: 'B', username: 'Ann', slug: 'my-board' }, 2);
	const ann = followPerson({ username: 'Ann', name: 'Ann', avatar: null }, 3);
	for (const f of [cats, board, ann]) await app.follows.toggle(f);
	expect(app.follows.list).toEqual([ann, board, cats]);
	expect([topicKey(' cats'), boardKey('ann', 'my-board'), personKey('ANN')].map(app.follows.isFollowed)).toEqual([true, true, true]);
	await app.follows.toggle(followTopic({ id: null, name: 'cats' }));
	expect(app.follows.list).toEqual([ann, board]);
	await app.follows.toggle(cats, 1);
	expect(app.follows.list).toEqual([ann, cats, board]);
	expect((await app.restart()).follows.list).toEqual([ann, cats, board]);
	const order: Follow[] = [ann, cats, board, ann, { ...cats, addedAt: 7 }];
	await app.follows.replaceAll(order);
	expect((await app.restart()).follows.list).toEqual([ann, cats, board]);
	app.fakes.store.failWrites = 'STORAGE_FULL';
	expect(await app.follows.replaceAll([])).toEqual({ ok: false, reason: 'full' });
	expect(app.follows.list).toHaveLength(3);
});

test('hidden pins and people are filtered until they are shown again', async () => {
	await app.hidden.hidePin(pin(1));
	await app.hidden.hidePerson({ username: 'User2', name: 'U', avatar: null });
	await app.hidden.hidePin(pin(3));
	await app.hidden.hidePin(pin(3));
	const next = await app.restart();
	expect(next.hidden.pins.map((p) => p.id)).toEqual(['1003', '1001']);
	expect(next.hidden.people.map((p) => p.username)).toEqual(['User2']);
	expect([1, 2, 3, 4].map((n) => next.hidden.allows(pin(n)))).toEqual([false, false, false, true]);
	expect(next.hidden.allows(pin(4, { author: null }))).toBe(true);
	next.fakes.store.failWrites = 'STORAGE_ERROR';
	expect(await next.hidden.unhide('pin', '1001')).toEqual({ ok: false, reason: 'error' });
	expect(next.hidden.allows(pin(1))).toBe(false);
	next.fakes.store.failWrites = null;
	await next.hidden.unhide('pin', '1001');
	await next.hidden.unhide('person', 'user2');
	expect([1, 2].map((n) => next.hidden.allows(pin(n)))).toEqual([true, true]);
	expect(disk('hidden', next)).toEqual(['pin:1003']);
});

test('feed copy: replaced as a whole, limited, dropped when damaged', async () => {
	expect(await app.feed.load()).toBeNull();
	const pins = Array.from({ length: 620 }, (_, i) => pin(i));
	expect(await app.feed.save({ pins, sourceKeys: ['a', 'b'], at: 5 })).toEqual({ ok: true });
	expect(await app.feed.load()).toEqual({ pins: pins.slice(0, 500), sourceKeys: ['a', 'b'], at: 5 });
	for (const v of Object.values(app.fakes.store.dump().feed)) expect(v.length).toBeLessThan(500_000);
	await app.feed.save({ pins: pins.slice(0, 60), sourceKeys: [], at: 6 });
	expect((await app.feed.load())?.pins).toHaveLength(60);
	expect(disk('feed')).toHaveLength(3);

	const store = app.saved().map((op) => (op.k === 'pins:01' ? { ...op, v: '[{' } : op));
	expect(await (await boot({ store })).feed.load()).toBeNull();
	app.fakes.store.failWrites = 'STORAGE_FULL';
	expect(await app.feed.save({ pins, sourceKeys: [], at: 7 })).toEqual({ ok: false, reason: 'full' });
	app.fakes.store.failWrites = null;
	await app.feed.clear();
	expect(await app.feed.load()).toBeNull();
});

test('Recently viewed that was only kept until Pinfold closes is turned on again that way', async () => {
	await app.settings.set({ history: 'session', historyDays: 7 });
	await app.history.add(pin(1));
	const off = await app.history.keep({ history: 'off' });
	const next = await app.restart();
	expect(next.settings.current).toMatchObject({ history: 'off', historyOn: 'session', historyDays: 7 });
	await app.history.setMode(app.settings.current.historyOn);
	expect(off.possible()).toBe(true);
	await off.undo();
	expect([app.settings.current.history, viewed(), disk('history')]).toEqual(['session', ['1001'], []]);
	await app.settings.set({ history: 'keep' });
	await app.settings.set({ history: 'off' });
	expect(app.settings.current.historyOn).toBe('keep');
});
