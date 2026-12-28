import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { FakeSeed } from '../../src/lib/native/fake/index.ts';
import { boot, hex, oldCollage, oldImages, oldPin, oldStorage, pin, pinUrl, type App } from './helpers.ts';

const UNSET: FakeSeed = { route: { blocked: 'unset' } };
const ONION = `${'abcdefg2'.repeat(7)}.onion`;
const I2P = 'http://proxyrr4qmb46amdiufytunrs6joupqzedxgakcgddmbwbawjk7a.b32.i2p';
const viaQuery = (u: string) => `https://bn.opnxng.com/image_proxy.php?url=${encodeURIComponent(u)}`;
const viaPlainQuery = (u: string) => `https://binternet.lunar.icu/image_proxy.php?url=${u}`;
const viaPath = (u: string) => `${I2P}/${u.replace('https://', '')}`;

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

/** Fills localStorage, starts the app and migrates. */
async function upgrade(values: Record<string, unknown>) {
	const storage = oldStorage(values);
	const app = await boot(UNSET);
	const report = await app.migrate.migrate();
	await app.loadData();
	return { app, storage, report };
}
const ids = (app: App) => app.library.pins.map((s) => s.pin.id);
const pinIds = (list: { id: string }[]) => list.map((p) => p.id);
const NONE = { favorites: 0, collections: 0, collectionPins: 0, follows: 0, hidden: 0, history: 0 };

test('empty: nothing to move, first run follows', async () => {
	const { app, report } = await upgrade({});
	expect(report).toEqual({ status: 'none', counts: NONE, damaged: [], routeNeedsChoice: false });
	expect(app.saved()).toEqual([]);
	expect((await app.Router.getRoute()).blocked).toBe('unset');
	expect(app.settings.current.onboarded).toBe(false);
});

test('v0.1.0: favourites, collages, settings and searches', async () => {
	const { app, storage, report } = await upgrade({
		favorites: [1, 2, 3].map((n) => oldPin(n)),
		collages: [
			oldCollage('m8xk2abcde', 'Second', [oldPin(7), oldPin(2), oldPin(8)], 2),
			oldCollage('m8xk1abcde', 'First', [oldPin(8)], 1),
			oldCollage('m8xk0abcde', 'Empty', [], 1)
		],
		settings: { proxyUrl: '', theme: 'light', themeColor: 'ocean' },
		'search-history': ['cats', 'dogs']
	});
	expect(report).toEqual({
		status: 'done',
		counts: { ...NONE, favorites: 3, collections: 3, collectionPins: 4 },
		damaged: [],
		routeNeedsChoice: false
	});
	expect(ids(app)).toEqual(['1001', '1002', '1003', '1007', '1008']);
	expect(app.library.collections.map((c) => [c.name, c.pinIds])).toEqual([
		['Favorites', ['1001', '1002', '1003']],
		['Second', ['1007', '1002', '1008']],
		['First', ['1008']],
		['Empty', []]
	]);
	expect(app.library.collections[1]).toMatchObject({
		id: 'm8xk2abcde',
		createdAt: Date.parse('2026-03-02T10:00:00Z'),
		updatedAt: Date.parse('2026-03-02T12:00:00Z')
	});
	expect(app.library.get('1001')).toEqual({
		id: '1001', title: 'Pin 1', description: 'About 1', alt: '',
		image: {
			sizes: [{ url: pinUrl(1, '236x'), w: 0, h: 0 }, { url: pinUrl(1), w: 0, h: 0 }],
			original: { url: pinUrl(1, 'originals'), w: 0, h: 0 }
		},
		slides: [], gif: null, video: null, color: '#a1b2c3', link: 'https://example.com/a',
		board: { id: '55', name: 'Nice things', username: 'user1', slug: 'nice-things' },
		author: { username: 'user1', name: 'User 1', avatar: 'https://i.pinimg.com/30x30_RS/a1.jpg' },
		createdAt: 'Tue, 01 Dec 2025 10:00:00 +0000', aiMarked: false, shopping: false, tags: []
	});
	expect(app.settings.current).toMatchObject({ theme: 'light', accent: 'sea', history: 'off', onboarded: true });
	expect(app.searches.list).toEqual(['cats', 'dogs']);
	expect((await app.Router.getRoute()).config).toEqual({ mode: 'direct' });
	expect(storage.keys()).toEqual(['collages', 'favorites', 'settings']);
	expect(ids(await app.restart())).toEqual(ids(app));
});

test('revival builds: follows, hidden, history; seen markers and feed copy are dropped', async () => {
	const day = 86_400_000;
	const long = Date.now() - 200 * day;
	const { app, storage, report } = await upgrade({
		favorites: [oldPin(1)],
		follows: {
			users: [{ username: 'Ann', fullName: 'Ann A', avatarUrl: viaQuery('https://i.pinimg.com/75x75_RS/a.jpg'), addedAt: 5 }, { username: 'ann' }, {}],
			topics: [{ query: 'Cats', addedAt: 6 }, { query: 'cats ' }, { addedAt: 1 }, { query: ' ' }, null],
			boards: [
				{ slug: 'bob/w%C3%A4lder', id: '77', name: 'Wälder', owner: 'bob', addedAt: 7 },
				{ slug: '/bob/wälder/' }, { slug: 'bob/new', addedAt: 8 }, { slug: 'broken' }
			],
			hiddenPinners: ['eve', 'eve', ''],
			hiddenPinIds: ['1001', '1099', hex(9), '1099'],
			seenPinIds: ['1', '2']
		},
		history: [{ pin: oldPin(3), viewedAt: Date.now() }, { pin: oldPin(1), viewedAt: long }, { pin: oldPin(3), viewedAt: long }],
		'feed-cache': { pins: [oldPin(4)], fetchedAt: 1, sourceKeys: [] },
		'feed-last-seen': '1004'
	});
	expect(report).toMatchObject({
		status: 'done', damaged: [],
		counts: { ...NONE, favorites: 1, follows: 4, hidden: 4, history: 2 }
	});
	expect(app.follows.list).toEqual([
		{ kind: 'person', key: 'person:ann', addedAt: 5, person: { username: 'Ann', name: 'Ann A', avatar: 'https://i.pinimg.com/75x75_RS/a.jpg' } },
		{ kind: 'topic', key: 'topic:cats', addedAt: 6, topic: { id: null, name: 'Cats' } },
		{ kind: 'board', key: 'board:bob/wälder', addedAt: 7, board: { id: '77', name: 'Wälder', username: 'bob', slug: 'wälder' } },
		{ kind: 'board', key: 'board:bob/new', addedAt: 8, board: { id: null, name: 'new', username: 'bob', slug: 'new' } }
	]);
	expect(app.hidden.people.map((p) => p.username)).toEqual(['eve']);
	expect(app.hidden.pins.map((p) => [p.id, p.title])).toEqual([['1001', 'Pin 1'], ['1099', ''], [`img_${hex(9)}`, '']]);
	// Entries older than the 30 day default stay, because the user never chose a limit.
	expect(app.history.entries.map((e) => [e.pin.id, e.at])).toEqual([['1003', expect.any(Number)], ['1001', long]]);
	expect(app.settings.current).toMatchObject({ history: 'keep', historyDays: 0, theme: 'dark', accent: 'rose' });
	expect(app.library.collections).toEqual([]);
	expect(await app.feed.load()).toBeNull();
	expect(storage.keys()).toEqual(['favorites', 'follows']);
});

test.each([
	['encoded query', viaQuery],
	['plain query', viaPlainQuery],
	['path', viaPath],
	['direct', (u: string) => u]
])('image addresses stored as %s become pinimg addresses', async (_, wrap) => {
	const { app } = await upgrade({
		favorites: [
			oldPin(1, { images: oldImages(1, wrap), carouselImages: [oldImages(1, wrap), oldImages(2, wrap)] }),
			oldPin(3, { images: { original: wrap(pinUrl(3)), '736x': wrap(pinUrl(3)), '236x': wrap(pinUrl(3)) } }),
			oldPin(4, { images: { original: wrap(pinUrl(4, 'originals').replace('.jpg', '.gif')), '736x': '', '236x': '' } })
		]
	});
	const [one, three, four] = app.library.pins.map((s) => s.pin);
	expect(one.image.sizes.map((s) => s.url)).toEqual([pinUrl(1, '236x'), pinUrl(1)]);
	expect(one.image.original?.url).toBe(pinUrl(1, 'originals'));
	expect(one.slides.map((s) => s.sizes[1].url)).toEqual([pinUrl(1), pinUrl(2)]);
	expect(three.image).toEqual({ sizes: [{ url: pinUrl(3), w: 0, h: 0 }], original: null });
	expect(four.image.sizes).toHaveLength(1);
	expect(four.gif?.url).toMatch(/originals.*\.gif$/);
	expect(JSON.stringify(app.saved())).not.toMatch(/image_proxy|opnxng|lunar|i2p/);
});

test('every kind of id keeps its pin; a lost picture keeps its text', async () => {
	const foreign = { original: 'https://evil.example/a.jpg', '736x': 'https://evil.example/a.jpg', '236x': '' };
	const { app, report } = await upgrade({
		favorites: [
			oldPin(1, { id: 1234567890123 }),
			oldPin(2, { id: 'e1_AfqPShxisMQZ6ysjvahN' }),
			oldPin(3, { id: hex(3) }),
			oldPin(4, { id: 'odd name' }),
			oldPin(5, { id: '0', images: oldImages(4) }),
			oldPin(6, { id: 'other', images: oldImages(4) }),
			oldPin(7, { id: undefined }),
			oldPin(8, { images: foreign }),
			oldPin(9, { id: 'x', images: undefined }),
			oldPin(10, { id: 'x', images: undefined, title: 'Another' })
		]
	});
	expect(report.counts.favorites).toBe(10);
	const got = ids(app);
	expect(got.slice(0, 3)).toEqual(['1234567890123', 'e1_AfqPShxisMQZ6ysjvahN', `img_${hex(3)}`]);
	expect(got[6]).toBe(`img_${hex(7)}`);
	for (const i of [3, 5, 8, 9]) expect(got[i]).toMatch(/^old_[0-9a-f]{16}$/);
	expect(new Set(got).size).toBe(10);
	expect(app.library.get('1008')).toMatchObject({ title: 'Pin 8', image: { sizes: [{ url: '', w: 0, h: 0 }], original: null } });

	const again = await upgrade({ collages: [oldCollage('a', 'A', [oldPin(4, { id: 'odd name' })])] });
	expect(ids(again.app)).toEqual([got[3]]);
});

test('duplicates in any list do no harm', async () => {
	const { app, report } = await upgrade({
		favorites: [oldPin(1, { images: {} }), oldPin(2), oldPin(1), oldPin(2)],
		collages: [oldCollage('same', 'A', [oldPin(1), oldPin(1)]), oldCollage('same', 'B', [oldPin(2)])],
		'search-history': ['a', 'A', 'a']
	});
	expect(report.counts).toMatchObject({ favorites: 2, collections: 2, collectionPins: 2 });
	expect(ids(app)).toEqual(['1001', '1002']);
	expect(app.library.get('1001')?.image.sizes[0].url).toBe(pinUrl(1, '236x'));
	expect(app.library.collections.map((c) => c.name)).toEqual(['A', 'B']);
	expect(app.searches.list).toEqual(['a']);
});

test('truncated JSON: the text is kept and reported, the rest moves', async () => {
	const cut = JSON.stringify([1, 2, 3].map((n) => oldPin(n, { description: 'ä😀"\\' }))).slice(0, -40);
	const { app, storage, report } = await upgrade({ favorites: cut, history: '[{"pin"', collages: [oldCollage('a', 'A', [oldPin(5)])] });
	expect(report).toMatchObject({ status: 'done', damaged: ['pinfold-favorites', 'pinfold-history'], counts: { favorites: 0, collections: 1 } });
	expect(ids(app)).toEqual(['1005']);
	expect(app.library.collections.map((c) => c.name)).toEqual(['A']);
	expect(app.fakes.store.dump().meta['damaged:pinfold-favorites']).toBe(JSON.stringify(cut));
	const expected = [{ key: 'pinfold-favorites', text: cut }, { key: 'pinfold-history', text: '[{"pin"' }];
	expect(await app.migrate.readDamaged()).toEqual(expected);
	expect(storage.keys()).toEqual(['collages', 'favorites']);

	const next = await app.restart();
	expect(await next.migrate.migrate()).toMatchObject({ status: 'already', damaged: ['pinfold-favorites', 'pinfold-history'] });
	await next.migrate.forgetDamaged();
	expect(Object.keys(next.fakes.store.dump().meta)).toEqual(['migration']);
	// The old copy in the web storage is still there, but it is not offered again.
	expect(await next.migrate.readDamaged()).toEqual([]);
});

test('null and wrong shapes: good entries move, the text is kept', async () => {
	const { app, report } = await upgrade({
		favorites: [oldPin(1), null, 'x', oldPin(2), {}],
		collages: [null, oldCollage('a', 'A', null), oldCollage('b', '', [null, oldPin(3)])],
		follows: 'null', history: [null, { pin: null }, { pin: oldPin(4) }], 'search-history': { a: 1 }
	});
	expect(report.status).toBe('done');
	expect(report.damaged.sort()).toEqual(['collages', 'favorites', 'follows', 'history', 'search-history'].map((k) => `pinfold-${k}`));
	expect(ids(app)).toEqual(['1001', '1002', '1003']);
	expect(app.library.collections.map((c) => [c.name, c.pinIds.length])).toEqual([['Favorites', 2], ['A', 0], ['Untitled', 1]]);
	expect(app.history.entries.map((e) => e.pin.id)).toEqual(['1004']);

	const all = await upgrade({ favorites: 'null', collages: 'null', settings: 'null' });
	expect(all.report).toMatchObject({ status: 'done', routeNeedsChoice: true });
	expect((await all.app.Router.getRoute()).blocked).toBe('damaged');
});

test('a very large damaged text is stored in rows Android can read', async () => {
	const text = `[${'ä'.repeat(700_000)}`;
	const { app } = await upgrade({ favorites: text });
	const rows = Object.entries(app.fakes.store.dump().meta).filter(([k]) => k.startsWith('damaged:'));
	expect(rows).toHaveLength(3);
	for (const [, v] of rows) expect(new TextEncoder().encode(v).length).toBeLessThan(1_600_000);
	expect((await app.migrate.readDamaged())[0].text === text).toBe(true);
	expect((await (await app.restart()).migrate.migrate()).damaged).toEqual(['pinfold-favorites']);
});

test('5,000 pins', async () => {
	const favorites = Array.from({ length: 3000 }, (_, i) => oldPin(i));
	const rest = Array.from({ length: 2000 }, (_, i) => oldPin(3000 + i));
	const { app, report } = await upgrade({ favorites, collages: [oldCollage('big', 'Big', rest)] });
	expect(report).toMatchObject({ status: 'done', counts: { favorites: 3000, collections: 1, collectionPins: 2000 } });
	expect(ids(app)).toEqual(pinIds([...favorites, ...rest]));
	expect(app.library.collections[1].pinIds).toEqual(pinIds(rest));
	expect(ids(await app.restart())).toEqual(ids(app));
});

test.each([
	['https://bn.opnxng.com', { mode: 'instance', base: 'https://bn.opnxng.com', images: 'query' }],
	['https://binternet.ducks.party/', { mode: 'instance', base: 'https://binternet.ducks.party', images: 'query' }],
	['https://my.example/binternet/', { mode: 'instance', base: 'https://my.example/binternet', images: 'query' }],
	[`HTTP://${ONION.toUpperCase()}`, { mode: 'instance', base: `http://${ONION}`, images: 'query' }],
	['http://abcdefg.onion', 'damaged'],
	[I2P, { mode: 'instance', base: I2P, images: 'path' }],
	['https://binternet.privacyredirect.com', 'retired-instance'],
	['https://binternet.lunar.icu/', 'retired-instance'],
	['abc.onion', 'damaged'],
	['http://localhost:8080', 'damaged'],
	['http://plain.example', 'damaged'],
	[5, 'damaged']
])('old address %s', async (proxyUrl, wanted) => {
	const { app, report } = await upgrade({ settings: { proxyUrl, theme: 'dark', themeColor: 'sage' } });
	const { config, blocked } = await app.Router.getRoute();
	expect(blocked ?? config).toEqual(wanted);
	expect(report).toMatchObject({ status: 'done', routeNeedsChoice: typeof wanted === 'string' });
	expect(app.fakes.router.requests).toEqual([]);
});

test('damaged settings block the network instead of using Pinterest', async () => {
	const { app, report } = await upgrade({ favorites: [oldPin(1)], settings: '{"proxyUrl":"http://abc' });
	expect((await app.Router.getRoute()).blocked).toBe('damaged');
	expect(report).toMatchObject({ status: 'done', routeNeedsChoice: true, damaged: ['pinfold-settings'] });
	expect(ids(app)).toEqual(['1001']);
	expect(app.settings.current.onboarded).toBe(true);
});

test('an instance the user already chose is left alone', async () => {
	oldStorage({ settings: { proxyUrl: '' } });
	const app = await boot({ route: { config: { mode: 'instance', base: `http://${ONION}` } } });
	expect((await app.migrate.migrate()).routeNeedsChoice).toBe(false);
	expect((await app.Router.getRoute()).config).toMatchObject({ base: `http://${ONION}` });
});

const accents = { rose: 'rose', sunset: 'rose', sage: 'leaf', amber: 'ochre', ocean: 'sea', lavender: 'iris', other: 'rose' };
test.each(Object.entries(accents))('colour %s becomes %s', async (themeColor, accent) => {
	const { app } = await upgrade({ settings: { proxyUrl: '', theme: 'dark', themeColor } });
	expect(app.settings.current).toMatchObject({ theme: 'dark', accent });
});

const LIBRARY = {
	favorites: [oldPin(1), oldPin(2)], collages: [oldCollage('a', 'A', [oldPin(3)])], history: [{ pin: oldPin(4), viewedAt: 9 }]
};

test('storage full: nothing changes, old data can be shown, try again works and keeps what was saved since', async () => {
	const storage = oldStorage(LIBRARY);
	const app = await boot(UNSET);
	app.fakes.store.failWrites = 'STORAGE_FULL';
	const report = await app.migrate.migrate();
	expect(report).toMatchObject({ status: 'failed', reason: 'full', counts: { favorites: 2, collections: 1 }, routeNeedsChoice: false });
	expect(app.saved()).toEqual([]);
	expect(storage.keys()).toEqual(['collages', 'favorites', 'history']);
	const old = app.migrate.oldLibrary();
	expect(pinIds(old.pins)).toEqual(['1001', '1002', '1003']);
	expect(old.collections.map((c) => c.name)).toEqual(['Favorites', 'A']);

	app.fakes.store.failWrites = null;
	await app.loadData();
	await app.library.save(pin(2, { title: 'Saved since' }));
	await app.library.save(pin(9));
	await app.settings.set({ accent: 'ink' });
	expect((await app.migrate.migrate()).status).toBe('done');
	expect(ids(app)).toEqual(['1009', '1002', '1001', '1003']);
	expect(app.library.get('1002')?.title).toBe('Saved since');
	expect(app.library.collections[0].pinIds).toEqual(['1001', '1002']);
	expect(app.settings.current).toMatchObject({ accent: 'ink', history: 'keep' });
	expect(ids(await app.restart())).toEqual(ids(app));
	expect(storage.keys()).toEqual(['collages', 'favorites']);
});

test('a row that does not read back right: new rows go, saved ones stay, old data stays', async () => {
	const storage = oldStorage(LIBRARY);
	const app = await boot({ ...UNSET, store: [{ ns: 'pin', k: '1009', v: JSON.stringify({ order: 5, value: pin(9) }) }] });
	const before = app.saved();
	const read = app.Store.read;
	let wrote = false;
	const write = app.Store.write;
	app.Store.write = async (o) => ((wrote = true), write(o));
	app.Store.read = async (o) => {
		const { rows } = await read(o);
		return { rows: wrote ? rows.filter((r) => r.k !== '1002') : rows };
	};
	expect(await app.migrate.migrate()).toMatchObject({ status: 'failed', reason: 'error' });
	expect(app.saved()).toEqual(before);
	expect(storage.keys()).toEqual(['collages', 'favorites', 'history']);
	app.Store.read = read;
	expect((await app.migrate.migrate()).status).toBe('done');
	await app.loadData();
	expect(ids(app)).toEqual(['1009', '1001', '1002', '1003']);
});

test('if even the clean-up fails, the next start completes the move', async () => {
	const storage = oldStorage(LIBRARY);
	const app = await boot(UNSET);
	const write = app.Store.write;
	app.Store.write = async (o) => {
		await write(o);
		app.fakes.store.failReads = app.fakes.store.failWrites = 'STORAGE_ERROR';
	};
	expect((await app.migrate.migrate()).status).toBe('failed');
	expect(storage.keys()).toHaveLength(3);
	const next = await app.restart();
	expect((await next.migrate.migrate()).status).toBe('done');
	expect(ids(next)).toEqual(['1001', '1002', '1003']);
	expect(next.library.collections).toHaveLength(2);
	expect(storage.keys()).toEqual(['collages', 'favorites']);
});

test('unreadable storage on either side fails without touching anything', async () => {
	const storage = oldStorage(LIBRARY);
	const app = await boot(UNSET);
	app.fakes.store.failReads = 'STORAGE_ERROR';
	expect((await app.migrate.migrate()).status).toBe('failed');
	app.fakes.store.failReads = null;
	storage.calls.fail = true;
	expect((await app.migrate.migrate()).status).toBe('failed');
	expect(app.migrate.oldLibrary()).toEqual({ pins: [], collections: [] });
	expect([app.saved(), storage.keys().length]).toEqual([[], 3]);
	expect((await app.Router.getRoute()).blocked).toBe('unset');
});

test('runs once; two calls at the same time are one move', async () => {
	oldStorage(LIBRARY);
	const app = await boot(UNSET);
	const reports = await Promise.all([app.migrate.migrate(), app.migrate.migrate()]);
	expect(reports.map((r) => r.status)).toEqual(['done', 'already']);
	await app.loadData();
	await app.library.remove(['1001']);
	const next = await app.restart();
	expect((await next.migrate.migrate()).status).toBe('already');
	expect(ids(next)).toEqual(['1002', '1003']);
});

test('safety copies go after 14 days, or at once with "Erase everything"', async () => {
	const { app, storage } = await upgrade({ ...LIBRARY, follows: {}, settings: {} });
	const at = Date.now();
	const later = async (days: number) => {
		vi.useFakeTimers({ now: at + days * 86_400_000, toFake: ['Date'] });
		const next = await app.restart();
		await next.migrate.migrate();
		return storage.keys();
	};
	expect(await later(13.9)).toEqual(['collages', 'favorites', 'follows', 'settings']);
	expect(await later(14.1)).toEqual([]);

	const again = await upgrade(LIBRARY);
	again.app.migrate.eraseOldCopies();
	expect(again.storage.keys()).toEqual([]);
});

beforeEach(() => vi.restoreAllMocks());

test('pictures of version 0.1 have no date either when the move worked only an hour after something was saved', async () => {
	vi.useFakeTimers({ toFake: ['Date'] });
	try {
		vi.setSystemTime(Date.UTC(2026, 11, 28, 12));
		oldStorage({ favorites: [1, 2, 3].map((n) => oldPin(n)) });
		const app = await boot(UNSET);
		app.fakes.store.failWrites = 'STORAGE_FULL';
		expect((await app.migrate.migrate()).status).toBe('failed');
		app.fakes.store.failWrites = null;
		await app.loadData();
		await app.library.save(pin(50));
		vi.setSystemTime(Date.UTC(2026, 11, 28, 13));
		expect((await app.migrate.migrate()).status).toBe('done');
		const dates = (a: App) => a.library.pins.map((s) => a.savedAt(s.rank));
		const right = [Date.UTC(2026, 11, 28, 12), null, null, null];
		expect(dates(app)).toEqual(right);
		const next = await boot({ store: app.saved() });
		await next.migrate.migrate();
		await next.loadData();
		expect(dates(next)).toEqual(right);
	} finally {
		vi.useRealTimers();
	}
});

test('pictures of version 0.1 have no date, also after the next start, and later ones do', async () => {
	const { app } = await upgrade({ favorites: [1, 2, 3].map((n) => oldPin(n)) });
	const dates = (a: App) => a.library.pins.map((s) => a.savedAt(s.rank));
	expect(dates(app)).toEqual([null, null, null]);
	await new Promise((done) => setTimeout(done, 5));
	await app.library.save(pin(50));
	const [latest, ...old] = dates(app);
	expect(latest).toBeGreaterThan(Date.now() - 10_000);
	expect(old).toEqual([null, null, null]);

	const next = await boot({ store: app.saved() });
	await next.migrate.migrate();
	await next.loadData();
	expect(dates(next)).toEqual([latest, null, null, null]);
});
