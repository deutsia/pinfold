// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { fakes } from '../../src/lib/native/fake/index.ts';
import { Router, type RouteConfig, type RouterCode } from '../../src/lib/native/index.ts';
import {
	addressProblem, facts, hidesAddress, hostOf, I2P_PORT, KNOWN_INSTANCES, netOf, revealsTo, routeName, stateName, testText, TOR_PORT, whatLeaves
} from '../../src/routes/settings/privacy/explain.ts';
import { clearsOnStart } from '../../src/lib/app/native-settings.ts';
import { keepOf, keepPatch } from '../../src/routes/settings/change.ts';
import { DEFAULTS } from '../../src/lib/data/settings.svelte.ts';

const MAIN = join(import.meta.dirname, '../../android/app/src/main');
const java = (name: string) => readFileSync(join(MAIN, `java/com/deutsia/pinfold/${name}.java`), 'utf8');

const ONION = `http://${'a'.repeat(56)}.onion`;
const DIRECT: RouteConfig = { mode: 'direct' };
const TOR: RouteConfig = { mode: 'tor', port: 9050 };
const PROXY: RouteConfig = { mode: 'proxy', type: 'http', host: '127.0.0.1', port: 8080 };
const instance = (base: string): RouteConfig => ({ mode: 'instance', base, images: 'query' });
const WEB = instance('https://bn.opnxng.com');
const quiet = { asYouType: false, follows: 0 };
const state = (config: RouteConfig | null) => ({
	config, blocked: config ? null : ('unset' as const),
	caps: { search: !!config, browse: !!config && config.mode !== 'instance', images: !!config, video: !!config && config.mode !== 'instance' }
});

beforeEach(() => fakes.reset());

test('the texts agree with the native code they describe', () => {
	const env = java('net/Env');
	expect(env).toContain(`torPort = ${TOR_PORT};`);
	expect(env).toContain(`i2pPort = ${I2P_PORT};`);

	const transport = java('net/Transport');
	// "The way to a proxy is not encrypted", "names are not looked up", "no cookies", "it never goes around".
	expect(transport).toContain('CookieJar.NO_COOKIES');
	expect(transport).toContain('env.sockets');
	expect(transport).toContain('via == Via.PLAIN ? Proxy.Type.DIRECT : via == Via.SOCKS ? Proxy.Type.SOCKS : Proxy.Type.HTTP');
	expect(transport).toContain('InetSocketAddress.createUnresolved(proxyHost(), port)');

	const config = java('net/RouteConfig');
	expect(config).toMatch(/endsWith\("\.onion"\)\) \{[\s\S]{0,120}via = Transport\.Via\.SOCKS/);
	expect(config).toMatch(/endsWith\("\.i2p"\)\) \{[\s\S]{0,120}via = Transport\.Via\.HTTP/);

	const policy = java('net/HostPolicy');
	expect(policy).toContain('if (kind != Kind.INSTANCE_SEARCH && kind != Kind.IMAGE) throw new RouteException("NOT_ON_ROUTE")');
	expect(policy).toContain('if (route.mode == RouteConfig.Mode.INSTANCE) return route.owns(url)');
	// All hosts there are. A new one has to be explained to the user first.
	const hosts = new Set([...policy.matchAll(/host\.equals\("([^"]+)"\)/g)].map((m) => m[1]));
	expect([...hosts].sort()).toEqual(['i.pinimg.com', 'paste.rs', 'pin.it', 's.pinimg.com', 'v1.pinimg.com', 'www.pinterest.com']);

	const core = java('net/RouterCore');
	expect(core).toContain('if (direct && guarded && !confirmDirect) throw new RouteException("NEEDS_CONFIRM")');
	expect(core).toContain('q=flowers');
	expect(core).toContain('%22flowers%22');

	const manifest = readFileSync(join(MAIN, 'AndroidManifest.xml'), 'utf8');
	expect(manifest).toContain('android:allowBackup="false"');
	expect(java('PrivateWebView')).toContain('IME_FLAG_NO_PERSONALIZED_LEARNING');
	expect(java('PrivateWebView')).toContain('PageNetwork.close();');
	expect(java('device/WindowPrivacy')).toContain('Build.VERSION.SDK_INT < 33');
});

test('the note says who gets what on each route', () => {
	const note = (c: RouteConfig | null, o = quiet) => whatLeaves(state(c), o).join(' ');
	expect(note(DIRECT)).toBe(
		'Searches and pictures go to Pinterest from your own internet address. Nothing goes to the makers of Pinfold.'
	);
	expect(note(TOR)).toMatch(/through Tor\. Pinterest does not see your internet address/);
	expect(note(PROXY)).toMatch(/Pinterest sees the proxy’s address, and the proxy sees yours/);
	expect(note(WEB)).toMatch(/go to bn\.opnxng\.com\. Its operator sees them, and your internet address/);
	expect(note(instance(ONION))).toMatch(/through Tor to a{10}….*\.onion\. Its operator sees them, but not your internet address/);
	expect(note(instance('http://example.i2p'))).toMatch(/through I2P to example\.i2p/);
	expect(note(null)).toBe('No connection is chosen yet. Pinfold sends nothing until you choose one.');
});

test('the note names follows and typing only where they are sent', () => {
	const on = { asYouType: true, follows: 3 };
	const direct = whatLeaves(state(DIRECT), on).join(' ');
	expect(direct).toMatch(/asked for what you follow/);
	expect(direct).toMatch(/while you type/);
	expect(whatLeaves(state(WEB), on).join(' ')).not.toMatch(/follow|type/);
	expect(whatLeaves(state(null), on)).toHaveLength(1);
});

test('only Tor and I2P are said to hide the address from the other end', () => {
	const cases: [RouteConfig, boolean][] = [
		[DIRECT, false], [TOR, true], [PROXY, false], [WEB, false], [instance(ONION), true], [instance('http://a.i2p'), true],
		// The end of the host decides, nothing else in the address.
		[instance('https://example.org/x.onion'), false], [instance('https://onion.example.org'), false], [instance('HTTP://A.I2P'), true]
	];
	for (const [config, hides] of cases) {
		expect(hidesAddress(config), JSON.stringify(config)).toBe(hides);
		const f = facts(config.mode, config.mode === 'instance' ? netOf(config.base) : 'web');
		const other = f.sees.filter((s) => !/network|relay/i.test(s.who));
		const learnsIt = other.some((s) => /(^|\s)your internet address/i.test(s.what) && !/not your internet address/i.test(s.what));
		expect(learnsIt, JSON.stringify(config)).toBe(!hides);
	}
});

test('leaving a hiding route for one that shows the address asks first, by name', () => {
	const now = state(TOR);
	expect(revealsTo(now, DIRECT)).toBe('Pinterest');
	expect(revealsTo(now, PROXY)).toBe('the operator of the proxy');
	expect(revealsTo(now, WEB)).toBe('the operator of bn.opnxng.com');
	expect(revealsTo(now, instance(ONION))).toBeNull();
	expect(revealsTo(state(instance('http://a.i2p')), DIRECT)).toBe('Pinterest');
	expect(revealsTo(state(DIRECT), WEB)).toBeNull();
	expect(revealsTo({ config: null, blocked: 'damaged' }, PROXY)).not.toBeNull();
	expect(revealsTo({ config: null, blocked: 'unset' }, DIRECT)).toBeNull();
});

test('every result of a test has its own words, and only real successes sound like one', () => {
	const codes: RouterCode[] = [
		'BLOCKED', 'NOT_ALLOWED', 'NOT_ON_ROUTE', 'ROUTE_DOWN', 'OFFLINE', 'TIMEOUT', 'CANCELLED', 'TOO_LARGE', 'BAD_CONTENT', 'TLS',
		'INVALID_ROUTE', 'NEEDS_CONFIRM', 'IO'
	];
	for (const config of [DIRECT, TOR, PROXY, WEB, instance(ONION), instance('http://a.i2p')]) {
		expect(testText(config, null, 1234)).toMatch(/^It works\. .* in 1\.2 seconds\.$/);
		for (const code of codes) expect(testText(config, code, 10), code).not.toMatch(/It works/);
	}
	expect(testText({ mode: 'tor', port: 9150 }, 'ROUTE_DOWN', 0)).toContain('9150');
	expect(testText(instance('http://a.i2p'), 'ROUTE_DOWN', 0)).toContain('4444');
});

test('addresses the router refuses get a reason; the known instances are accepted', async () => {
	const bad: [string, RegExp][] = [
		['', /Type an address/], ['bn.opnxng.com', /Start with https/], ['http://bn.opnxng.com', /must start with https/],
		['http://short.onion', /56 letters/], ['https://name.i2p', /starts with http:/], ['https://localhost', /public name/],
		['https://127.0.0.1', /public name/], ['HTTP://AAAA.ONION', /56 letters/]
	];
	for (const [base, reason] of bad) {
		await expect(Router.setRoute({ config: instance(base) }), base).rejects.toMatchObject({ code: 'INVALID_ROUTE' });
		expect(addressProblem(base), base).toMatch(reason);
	}
	for (const { base, images } of KNOWN_INSTANCES) {
		const s = await Router.setRoute({ config: { mode: 'instance', base, images } });
		expect(s.config).toMatchObject({ base });
	}
	expect((await Router.getRoute()).config?.mode).toBe('instance');
});

test('names of routes are short and unmistakable', () => {
	expect(routeName(DIRECT)).toBe('Direct');
	expect(routeName(TOR)).toBe('Tor, port 9050');
	expect(routeName(PROXY)).toBe('Proxy, 127.0.0.1:8080');
	expect(routeName(WEB)).toBe('bn.opnxng.com');
	expect(routeName(instance(ONION))).toMatch(/\.onion through Tor$/);
	expect(stateName({ config: null, blocked: 'damaged' })).toMatch(/Nothing is sent/);
	expect(hostOf('nonsense')).toBe('');
});

test('loaded pictures are cleared at start exactly when no history is kept and the user left that on', () => {
	expect(clearsOnStart({ history: 'off', clearCacheOnStart: true })).toBe(true);
	expect(clearsOnStart({ history: 'session', clearCacheOnStart: true })).toBe(true);
	expect(clearsOnStart({ history: 'keep', clearCacheOnStart: true })).toBe(false);
	expect(clearsOnStart({ history: 'keep', clearCacheOnStart: true }, true)).toBe(true);
	expect(clearsOnStart({ history: 'off', clearCacheOnStart: false }, true)).toBe(false);
	for (const keep of ['session', '7', '30', '0'] as const) expect(keepOf({ ...DEFAULTS, ...keepPatch(keep) })).toBe(keep);
});
