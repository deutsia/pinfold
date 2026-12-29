// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { FakeSeed } from '../../src/lib/native/fake/index.ts';
import type { Op } from '../../src/lib/native/index.ts';

const setStyle = vi.hoisted(() => vi.fn(async (_: { style: string }) => {}));
vi.mock('@capacitor/core', async (original) => ({ ...(await original<object>()), SystemBars: { setStyle } }));

const holder = globalThis as { __pinfoldSeed?: FakeSeed };
const setting = (k: string, v: unknown): Op => ({ ns: 'setting', k, v: JSON.stringify(v) });
const UNSET = { config: null, blocked: 'unset' } as const;

/** A fresh start of the app on top of this content. */
async function start(seed: FakeSeed) {
	holder.__pinfoldSeed = seed;
	vi.resetModules();
	const [shell, native, { fakes }, { settings }, { passSettings }] = await Promise.all([
		import('../../src/lib/app/app.svelte.ts'),
		import('../../src/lib/native/index.ts'),
		import('../../src/lib/native/fake/index.ts'),
		import('../../src/lib/data/settings.svelte.ts'),
		import('../../src/lib/app/native-settings.ts')
	]);
	const setCache = vi.spyOn(native.Router, 'setCache');
	return { ...shell, ...native, fakes, settings, setCache, passSettings };
}
const OLD = { 'pinfold-favorites': [{ id: '12', title: 'A', images: { '236x': 'https://i.pinimg.com/236x/a/b/c.jpg' } }] };

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

test('a first start waits for the user, and nothing can leave before', async () => {
	const s = await start({ route: UNSET });
	await s.boot();
	expect([s.app.phase, s.app.firstRun]).toEqual(['ready', true]);
	expect(['/', '/search', '/pin/1', '/import', '/library', '/settings', '/settings/instance'].some(s.mayShow)).toBe(false);
	expect(s.mayShow('/welcome')).toBe(true);
	await expect(s.Router.request({ id: '1', kind: 'api', url: 'https://www.pinterest.com/resource/a/get/' })).rejects.toMatchObject({ code: 'BLOCKED' });
	expect(s.fakes.router.requests).toEqual([]);
});

test('the button stores that it was tapped, and only then lets Pinterest be asked', async () => {
	const s = await start({ route: UNSET });
	await s.boot();
	const order: string[] = [];
	const { write } = s.Store;
	vi.spyOn(s.Store, 'write').mockImplementation((o) => (order.push('write'), write(o)));
	const { setRoute } = s.Router;
	vi.spyOn(s.Router, 'setRoute').mockImplementation((o) => (order.push('route'), expect(o).toEqual({ config: { mode: 'direct' } }), setRoute(o)));
	expect(await s.begin()).toEqual({ ok: true });
	expect(order.slice(0, 2)).toEqual(['write', 'route']);
	expect(s.app.firstRun).toBe(false);
	expect(s.app.route?.config).toEqual({ mode: 'direct' });
	expect(s.settings.current).toMatchObject({ onboarded: true, history: 'off', recentSearches: true, hideAi: true });
	// Only what was tapped counts as chosen, so the rest can still be offered in its place.
	expect(s.fakes.store.dump().setting).toEqual({ onboarded: 'true' });
});

test('with full storage the button changes nothing and opens nothing', async () => {
	const s = await start({ route: UNSET });
	await s.boot();
	s.fakes.store.failWrites = 'STORAGE_FULL';
	expect(await s.begin()).toEqual({ ok: false, reason: 'full' });
	expect(s.app.firstRun).toBe(true);
	expect((await s.Router.getRoute()).blocked).toBe('unset');
});

test('when an instance was in use before, Pinterest is not used: the app opens and asks', async () => {
	const s = await start({ route: UNSET });
	await s.Router.block({ reason: 'damaged' });
	await s.Router.block({ reason: 'unset' });
	await s.boot();
	expect(s.app.firstRun).toBe(true);
	expect(await s.begin()).toEqual({ ok: true });
	expect([s.app.firstRun, s.app.route?.config, s.app.route?.blocked]).toEqual([false, null, 'unset']);
});

test('people who had the app before go straight in, with their data', async () => {
	for (const [k, v] of Object.entries(OLD)) localStorage.setItem(k, JSON.stringify(v));
	const s = await start({ route: UNSET });
	await s.boot();
	expect(s.app).toMatchObject({ phase: 'ready', firstRun: false, report: { status: 'done', counts: { favorites: 1 } } });
	expect(s.app.route?.config).toEqual({ mode: 'direct' });
	expect(document.documentElement.dataset.theme).toBe('dark');
});

test('a move that fails can be tried again or left for later', async () => {
	for (const [k, v] of Object.entries(OLD)) localStorage.setItem(k, JSON.stringify(v));
	const s = await start({ route: UNSET });
	s.fakes.store.failWrites = 'STORAGE_FULL';
	await s.boot();
	expect(s.app).toMatchObject({ phase: 'move-failed', report: { reason: 'full' } });
	await s.boot({ skipMove: true });
	expect([s.app.phase, s.app.firstRun]).toEqual(['ready', false]);
	s.fakes.store.failWrites = null;
	await s.boot();
	expect(s.app).toMatchObject({ phase: 'ready', report: { status: 'done' } });
});

test.each([false, true])('full storage is told apart from storage that cannot be read, something to move: %s', async (old) => {
	if (old) for (const [k, v] of Object.entries(OLD)) localStorage.setItem(k, JSON.stringify(v));
	const s = await start({ store: [setting('onboarded', true)] });
	s.fakes.store.failReads = 'STORAGE_FULL';
	await s.boot();
	expect([s.app.phase, s.app.full]).toEqual(['unreadable', true]);
	s.fakes.store.failReads = 'STORAGE_ERROR';
	await s.boot();
	expect([s.app.phase, s.app.full]).toEqual(['unreadable', false]);
	s.fakes.store.failReads = null;
	await s.boot();
	expect([s.app.phase, s.app.full]).toEqual(['ready', false]);
});

test('storage that cannot be read is reported, and another try can succeed', async () => {
	const s = await start({ store: [setting('onboarded', true)] });
	s.fakes.store.failReads = 'STORAGE_ERROR';
	await s.boot();
	expect(s.app.phase).toBe('unreadable');
	s.fakes.store.failReads = null;
	await s.boot();
	expect([s.app.phase, s.app.firstRun]).toEqual(['ready', false]);
});

test('the bars follow the theme', async () => {
	for (const [theme, style] of [['black', 'DARK'], ['dark', 'DARK'], ['light', 'LIGHT'], ['system', 'DEFAULT']] as const) {
		const s = await start({ store: [setting('onboarded', true), setting('theme', theme)] });
		await s.boot();
		expect(setStyle).toHaveBeenLastCalledWith({ style });
		expect(document.documentElement.dataset.theme).toBe(theme);
	}
});

const MB = 1024 * 1024;

test.each([
	['nothing chosen', [], { maxBytes: 250 * MB, clearOnStart: true }],
	['history kept', [setting('history', 'keep')], { maxBytes: 250 * MB, clearOnStart: true }],
	['pictures kept, with a limit from before', [setting('clearCacheOnStart', false), setting('cacheMb', 0)], { maxBytes: 250 * MB, clearOnStart: false }]
])('stored pictures: %s', async (_name, store, sent) => {
	const s = await start({ store });
	await s.boot();
	await s.passSettings();
	await s.passSettings();
	expect(s.setCache.mock.calls).toEqual([[sent]]);
});

const windowCalls = (s: Awaited<ReturnType<typeof start>>) =>
	s.fakes.device.calls.filter((c) => c.method === 'setWindowPrivacy').map((c) => c.args);

test('hiding in recent apps is on by default, but not where it would block screenshots', async () => {
	const s = await start({});
	await s.boot();
	await s.passSettings();
	expect(windowCalls(s)).toEqual([{ hideInRecents: true, blockScreenshots: false }]);

	const old = await start({});
	vi.spyOn(old.Device, 'info').mockResolvedValue({ version: '1', sdk: 30, webView: '111', fontScale: 1 });
	await old.boot();
	await old.passSettings();
	expect(windowCalls(old)).toEqual([]);
	expect(old.settings.current.hideInRecents).toBe(false);
	await old.passSettings();
	expect(windowCalls(old)).toEqual([{ hideInRecents: false, blockScreenshots: false }]);
	// Asked for by the user it is done all the same.
	await old.settings.set({ hideInRecents: true });
	await old.passSettings();
	expect(windowCalls(old).at(-1)).toEqual({ hideInRecents: true, blockScreenshots: false });
});

test('app lock shows what native code really has', async () => {
	const s = await start({});
	await s.boot();
	vi.spyOn(s.Device, 'setAppLock').mockImplementation(async ({ enabled }) => ({ enabled: enabled ? false : enabled }));
	await s.settings.set({ appLock: true });
	await s.passSettings();
	expect(s.settings.current.appLock).toBe(false);
});

test('a setting that could not be applied is sent again next time', async () => {
	const s = await start({});
	await s.boot();
	s.setCache.mockRejectedValueOnce(new Error('IO'));
	await s.passSettings();
	await s.passSettings();
	expect(s.setCache).toHaveBeenCalledTimes(2);
	expect(document.body.textContent).toContain("couldn't be applied");
});

test('turning an instance on empties Home, so that nothing from before stays', async () => {
	const s = await start({ route: { config: { mode: 'direct' } } });
	const { feed } = await import('../../src/lib/feed/feed.svelte.ts');
	await s.boot();
	await feed.open();
	expect(feed.view).not.toBeNull();
	await s.Router.setRoute({ config: { mode: 'instance', base: 'https://pics.example.org' } });
	await vi.waitFor(() => expect(feed.view).toBeNull());
});
