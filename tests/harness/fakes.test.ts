import { beforeEach, expect, test, vi } from 'vitest';
import { codeOf, Device, Player, Router, Store } from '../../src/lib/native/index.ts';
import type { RequestKind, RouterCode } from '../../src/lib/native/index.ts';
import { fakes } from '../../src/lib/native/fake/index.ts';

const seedHolder = globalThis as { __pinfoldSeed?: unknown };

beforeEach(() => {
	delete seedHolder.__pinfoldSeed;
	fakes.reset();
});

const resource = (name: string, options: object) =>
	`https://www.pinterest.com/resource/${name}/get/?data=${encodeURIComponent(JSON.stringify({ options }))}`;
const ask = (url: string, kind: RequestKind = 'api', id = 'r') => Router.request({ id, kind, url });
const refusal = async (p: Promise<unknown>) => codeOf(await p.then(() => null, (e: unknown) => e));
const search = async (query: string, bookmark = '') => {
	const r = await ask(resource('BaseSearchResource', { query, scope: 'pins', bookmarks: [bookmark] }));
	const { data, bookmark: next } = JSON.parse(r.body).resource_response;
	return { ids: data.results.filter((p: { type: string }) => p.type === 'pin').map((p: { id: string }) => p.id), next };
};

test('search pages are full, continue and never repeat an id', async () => {
	const seen = new Set<string>();
	let bookmark = '';
	let pages = 0;
	while (bookmark !== '-end-') {
		const { ids, next } = await search('cottage', bookmark);
		expect(ids).toHaveLength(12);
		for (const id of ids) {
			expect(id).toMatch(/^(\d{1,25}|e1_[A-Za-z0-9_-]{10,200})$/);
			expect(seen.has(id)).toBe(false);
			seen.add(id);
		}
		bookmark = next;
		pages++;
	}
	expect(pages).toBe(90);
	expect(seen.size).toBeGreaterThan(1000);
	expect((await search('nothing')).ids).toEqual([]);
});

test('pin detail works for numeric ids only', async () => {
	const good = JSON.parse((await ask(resource('PinResource', { id: '123' }))).body);
	expect(good.resource_response.data.id).toBe('123');
	expect((await ask(resource('PinResource', { id: 'e1_AfqPShxisMQZ6ysjvahN' }))).status).toBe(404);
	expect((await ask(resource('NoSuchResource', {}))).status).toBe(404);
});

test('every RouterCode and any reply can be forced', async () => {
	const codes: RouterCode[] = ['ROUTE_DOWN', 'OFFLINE', 'TIMEOUT', 'TOO_LARGE', 'TLS', 'IO'];
	for (const code of codes) {
		fakes.router.failWith = code;
		expect(await refusal(search('a'))).toBe(code);
	}
	fakes.router.failWith = null;
	fakes.router.reply = { status: 429, contentType: 'text/html', body: '<html>' };
	expect((await ask(resource('PinResource', { id: '1' }))).status).toBe(429);
	fakes.router.reply = null;
	fakes.router.handler = ({ url }) => (url.href.includes('UserResource') ? 'TIMEOUT' : null);
	expect(await refusal(ask(resource('UserResource', { username: 'a' })))).toBe('TIMEOUT');
	expect((await search('a')).ids).toHaveLength(12);
});

test('routes: invalid input keeps the old one, direct after Tor needs a yes, blocked refuses', async () => {
	const changes: number[] = [];
	const listener = await Router.addListener('route', (s) => changes.push(s.epoch));
	const tor = await Router.setRoute({ config: { mode: 'tor', port: 9050 } });
	expect(tor.caps).toEqual({ search: true, browse: true, images: true, video: true });
	for (const base of ['abc.onion', 'http://plain.example', 'https://10.0.0.1', 'https://a.example/?x=1', 'http://abc.onion', 'https://a.i2p', 'https://nas.lan', 'https://a.example/a b']) {
		expect(await refusal(Router.setRoute({ config: { mode: 'instance', base, images: 'query' } }))).toBe('INVALID_ROUTE');
	}
	expect((await Router.getRoute()).config).toEqual({ mode: 'tor', port: 9050 });
	expect(await refusal(Router.setRoute({ config: { mode: 'direct' } }))).toBe('NEEDS_CONFIRM');
	await Router.setRoute({ config: { mode: 'direct' }, confirmDirect: true });
	const blocked = await Router.block({ reason: 'damaged' });
	expect(blocked).toMatchObject({ config: null, blocked: 'damaged', caps: { search: false } });
	expect(await refusal(search('a'))).toBe('BLOCKED');
	expect(changes).toHaveLength(3);
	await listener.remove();
	for (const host of ['abc.onion', 'a.i2p', '1.2.3', 'a b']) {
		const config = { mode: 'proxy' as const, type: 'socks5' as const, host, port: 1080 };
		expect(await refusal(Router.setRoute({ config }))).toBe('INVALID_ROUTE');
	}
	await Router.setRoute({ config: { mode: 'proxy', type: 'http', host: '192.168.1.5', port: 8080 } });
});

test('once Tor was in use, blocking does not lift the question before direct', async () => {
	await Router.setRoute({ config: { mode: 'direct' } });
	await Router.setRoute({ config: { mode: 'tor', port: 9050 } });
	await Router.block({ reason: 'unset' });
	expect(await refusal(Router.setRoute({ config: { mode: 'direct' } }))).toBe('NEEDS_CONFIRM');
	expect(await Router.testRoute({ config: { mode: 'direct' } })).toMatchObject({ ok: false, code: 'NEEDS_CONFIRM' });
	await Router.setRoute({ config: { mode: 'direct' }, confirmDirect: true });
	expect((await Router.testRoute({ config: { mode: 'direct' } })).ok).toBe(true);
});

test('an instance offers search and pictures only', async () => {
	const s = await Router.setRoute({ config: { mode: 'instance', base: 'https://b.example', images: 'query' } });
	expect(s.caps).toEqual({ search: true, browse: false, images: true, video: false });
	expect((await ask('https://b.example/search.php?q=cottage', 'instance-search')).body).toContain('img-container');
	expect(await refusal(ask('https://c.example/search.php?q=a', 'instance-search'))).toBe('NOT_ALLOWED');
	expect(await refusal(search('a'))).toBe('NOT_ON_ROUTE');
	expect(await refusal(ask('https://paste.rs/abc', 'legacy-share'))).toBe('NOT_ON_ROUTE');
	const video = { url: 'https://v1.pinimg.com/a.mp4', type: 'mp4' as const, title: '', w: 1, h: 1, loop: false, muted: false };
	expect(await refusal(Player.play(video))).toBe('NOT_ON_ROUTE');
});

test('kinds accept only their own address', async () => {
	expect(await refusal(ask('https://evil.example/resource/x/get/'))).toBe('NOT_ALLOWED');
	expect(await refusal(ask('https://paste.rs/a/b', 'legacy-share'))).toBe('NOT_ALLOWED');
	expect(JSON.parse((await ask('https://paste.rs/abc', 'legacy-share')).body).p).toHaveLength(2);
	expect((await ask('https://pin.it/abc', 'short-link')).location).toContain('/pin/');
});

test('cancel and route changes stop running requests', async () => {
	fakes.router.delayMs = 5000;
	const url = resource('PinResource', { id: '1' });
	const first = refusal(ask(url, 'api', 'one'));
	await Router.cancel({ id: 'one' });
	expect(await first).toBe('CANCELLED');
	const second = refusal(ask(url, 'api', 'two'));
	await Router.block({ reason: 'unset' });
	expect(await second).toBe('CANCELLED');
});

test('store: ordered pages, all or nothing, forced failures', async () => {
	const ops = Array.from({ length: 1200 }, (_, i) => ({ ns: 'pin' as const, k: String(i).padStart(5, '0'), v: `${i}` }));
	await Store.write({ ops: [...ops].reverse() });
	const first = await Store.read({ ns: 'pin' });
	expect(first.rows).toHaveLength(500);
	const next = await Store.read({ ns: 'pin', after: first.rows[499].k, limit: 1000 });
	expect(next.rows.map((r) => r.v)).toEqual(ops.slice(500).map((o) => o.v));

	fakes.store.failWrites = 'STORAGE_FULL';
	expect(await refusal(Store.write({ ops: [{ ns: 'pin', k: '00000', v: null }] }))).toBe('STORAGE_FULL');
	fakes.store.failWrites = null;
	const half = [{ ns: 'pin', k: '00000', v: null }, { ns: 'nope', k: 'a', v: 'b' }] as never;
	expect(await refusal(Store.write({ ops: half }))).toBe('STORAGE_ERROR');
	expect(fakes.store.dump().pin['00000']).toBe('0');
	await Store.clear({ ns: ['pin'] });
	expect((await Store.size()).bytes).toBe(0);
});

test('incoming links wait for the first listener; the seed sets the start state', async () => {
	fakes.device.emitIncoming({ kind: 'link', value: 'pinfold://import/abc' });
	const cb = vi.fn();
	await Device.addListener('incoming', cb);
	expect(cb).toHaveBeenCalledExactlyOnceWith({ kind: 'link', value: 'pinfold://import/abc' });

	seedHolder.__pinfoldSeed = {
		route: { blocked: 'unset' },
		store: [{ ns: 'setting', k: 'theme', v: '"dark"' }]
	};
	fakes.reset();
	expect((await Router.getRoute()).blocked).toBe('unset');
	expect((await Store.read({ ns: 'setting' })).rows).toEqual([{ k: 'theme', v: '"dark"' }]);
	expect((await Router.setRoute({ config: { mode: 'direct' } })).config).toEqual({ mode: 'direct' });
});
