// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { fakes } from '../../src/lib/native/fake/index.ts';
import { Router, type BlockReason, type RouteConfig, type RouterCode } from '../../src/lib/native/index.ts';
import { hostOf, instanceState, netOf, shortAddress } from '../../src/lib/instance.ts';
import { addressProblem, KNOWN_INSTANCES, needs, operatorSees, tidy, wholeAddress, whyNot } from '../../src/routes/settings/instance/explain.ts';
import { howItWorks } from '../../src/routes/settings/privacy/explain.ts';
import { keepOf, keepPatch } from '../../src/routes/settings/change.ts';
import { DEFAULTS } from '../../src/lib/data/settings.svelte.ts';

const MAIN = join(import.meta.dirname, '../../android/app/src/main');
const java = (name: string) => readFileSync(join(MAIN, `java/com/deutsia/pinfold/${name}.java`), 'utf8');

const ONION = `http://${'a'.repeat(56)}.onion`;
const PINTEREST: RouteConfig = { mode: 'direct' };
const WEB = 'https://bn.opnxng.com';
const instance = (base: string): RouteConfig => ({ mode: 'instance', base });

beforeEach(() => fakes.reset());

test('the texts agree with the native code they describe', () => {
	const env = java('net/Env');
	expect(env).toContain('torPort = 9050;');
	expect(env).toContain('i2pPort = 4444;');

	const transport = java('net/Transport');
	expect(transport).toContain('CookieJar.NO_COOKIES');
	expect(transport).toContain('env.sockets');
	expect(transport).toContain('via == Via.PLAIN ? Proxy.Type.DIRECT : via == Via.SOCKS ? Proxy.Type.SOCKS : Proxy.Type.HTTP');

	const config = java('net/RouteConfig');
	expect(config).toMatch(/endsWith\("\.onion"\)\) \{[\s\S]{0,120}via = Transport\.Via\.SOCKS/);
	expect(config).toMatch(/endsWith\("\.i2p"\)\) \{[\s\S]{0,120}via = Transport\.Via\.HTTP/);

	const policy = java('net/HostPolicy');
	expect(policy).toContain('if (kind != Kind.INSTANCE_SEARCH && kind != Kind.IMAGE) throw new RouteException("NOT_ON_ROUTE")');
	expect(policy).toContain('if (route.isInstance()) return route.owns(url)');
	// All hosts there are. A new one has to be explained to the user first.
	const hosts = new Set([...policy.matchAll(/host\.equals\("([^"]+)"\)/g)].map((m) => m[1]));
	expect([...hosts].sort()).toEqual(['api.pinterest.com', 'i.pinimg.com', 'paste.rs', 'pin.it', 'pinfold.deutsia.com', 's.pinimg.com', 'v1.pinimg.com', 'www.pinterest.com']);

	const core = java('net/RouterCore');
	expect(core).toContain('if (route.privacy() < guard && !confirmed) throw new RouteException("NEEDS_CONFIRM")');

	const manifest = readFileSync(join(MAIN, 'AndroidManifest.xml'), 'utf8');
	expect(manifest).toContain('android:allowBackup="false"');
	expect(java('PrivateWebView')).toContain('IME_FLAG_NO_PERSONALIZED_LEARNING');
	expect(java('PrivateWebView')).toContain('PageNetwork.close();');
	expect(java('device/WindowPrivacy')).toContain('Build.VERSION.SDK_INT < 33');
});

test('the note says who gets what', () => {
	const note = (config: RouteConfig | null, follows = 0) => howItWorks({ config, blocked: config ? null : 'damaged' }, follows).join(' ');
	expect(note(PINTEREST)).toBe('Pictures come straight from Pinterest. Like any website, it sees your internet address and what you search for. It may guess that it is you again.');
	expect(note(instance(WEB))).toMatch(/through bn\.opnxng\.com\. .* your searches and your internet address/);
	expect(note(instance(ONION))).toMatch(/through a{10}….*\.onion\. .*not your internet address/);
	expect(note(instance(WEB))).toMatch(/“More like this” searches with words about the picture, so they see those, too\./);
	expect(note(PINTEREST)).not.toMatch(/More like this/);
	expect(note(null)).toBe('The way you used before no longer works. Pictures are paused until you choose where they should come from.');
	expect(note(PINTEREST, 3)).toMatch(/what you follow/);
	expect(note(instance(WEB), 3)).not.toMatch(/follow/);
});

test('only I2P and Tor are said to hide the address from the operator', () => {
	const cases: [string, 'web' | 'onion' | 'i2p'][] = [
		[WEB, 'web'], [ONION, 'onion'], ['http://a.i2p', 'i2p'], ['HTTP://A.I2P', 'i2p'],
		// The end of the host decides, nothing else in the address.
		['https://example.org/x.onion', 'web'], ['https://onion.example.org', 'web']
	];
	for (const [base, net] of cases) {
		expect(netOf(base), base).toBe(net);
		expect(/not your internet address/.test(operatorSees(base)), base).toBe(net !== 'web');
		expect(needs(net) === null, base).toBe(net === 'web');
	}
});

test('every reason why an instance was not turned on has its own words', () => {
	const codes: RouterCode[] = [
		'BLOCKED', 'NOT_ALLOWED', 'NOT_ON_ROUTE', 'ROUTE_DOWN', 'OFFLINE', 'TIMEOUT', 'CANCELLED', 'TOO_LARGE', 'BAD_CONTENT', 'TLS',
		'INVALID_ROUTE', 'NEEDS_CONFIRM', 'IO', 'NO_PICTURES', 'TOO_MANY', 'SERVER_ERROR'
	];
	for (const base of [WEB, ONION, 'http://a.i2p']) {
		for (const code of codes) expect(whyNot(base, code), code).toMatch(/\.$/);
	}
	expect(whyNot('http://a.i2p', 'ROUTE_DOWN')).toContain('I2P app');
	expect(whyNot(ONION, 'ROUTE_DOWN')).toContain('Tor app');
	expect(whyNot(WEB, 'ROUTE_DOWN')).not.toMatch(/app/);
});

test('addresses the router refuses get a reason; the known instances are accepted, those for every phone first', async () => {
	const bad: [string, RegExp][] = [
		['', /Type an address/], ['bn.opnxng.com', /Start with https/], ['http://bn.opnxng.com', /must start with https/],
		['http://short.onion', /56 letters/], ['https://name.i2p', /starts with http:/], ['https://localhost', /public name/],
		['https://127.0.0.1', /public name/], ['HTTP://AAAA.ONION', /56 letters/]
	];
	for (const [base, reason] of bad) {
		await expect(Router.setRoute({ config: instance(base) }), base).rejects.toMatchObject({ code: 'INVALID_ROUTE' });
		expect(addressProblem(base), base).toMatch(reason);
		expect(tidy(base), base).toBeNull();
	}
	expect(KNOWN_INSTANCES.map((k) => netOf(k.base))).toEqual(['web', 'web', 'i2p']);
	for (const { base, images } of KNOWN_INSTANCES) {
		const s = await Router.setRoute({ config: { mode: 'instance', base, images }, confirmed: true });
		expect(s.config).toEqual({ mode: 'instance', base, images });
		expect(tidy(base)).toBe(base);
	}
});

test('the row in Settings says which instance is on, or what one is for', () => {
	const row = (config: RouteConfig | null, blocked: BlockReason | null = null) => instanceState({ config, blocked });
	const off = 'Off. Gets pictures through another website instead of straight from Pinterest.';
	expect(row(PINTEREST)).toBe(off);
	expect(row(null, 'unset')).toBe(off);
	expect(row(null, 'damaged')).toBe('Needs your choice');
	expect(row(instance(WEB))).toBe('bn.opnxng.com');
	expect(row(instance(KNOWN_INSTANCES[2].base))).toBe('I2P instance');
	expect(shortAddress(ONION)).toHaveLength(21);
	expect(shortAddress('https://pics.example.org:8443/a/')).toBe('pics.example.org:8443/a');
	expect(shortAddress('nonsense')).toBe('');
	expect(hostOf('nonsense')).toBe('');
});

test('an address may be typed without its start', () => {
	expect(wholeAddress(' bn.opnxng.com/ ')).toBe(WEB);
	expect(wholeAddress('a.i2p')).toBe('http://a.i2p');
	expect(wholeAddress(ONION.slice(7) + '/')).toBe(ONION);
	expect(wholeAddress('ftp://a.i2p')).toBe('ftp://a.i2p');
	expect(wholeAddress('example.org/x.onion')).toBe('https://example.org/x.onion');
	expect(wholeAddress('')).toBe('');
});

test('each choice for the history is stored and read back', () => {
	for (const keep of ['session', '7', '30', '0'] as const) expect(keepOf({ ...DEFAULTS, ...keepPatch(keep) })).toBe(keep);
});

test('an address is added the way the router stores it', () => {
	expect(tidy('https://Pics.Example.org/')).toBe('https://pics.example.org');
	expect(tidy('https://example.org/binternet/')).toBe('https://example.org/binternet');
	expect(tidy('http://name.i2p')).toBe('http://name.i2p');
	expect(tidy('https://example.org/?q=a')).toBeNull();
});
