import instancePage1 from '../../../../tests/harness/fixtures/binternet_search_page1.html?raw';
import instancePage2 from '../../../../tests/harness/fixtures/binternet_search_page2.html?raw';
import type { BlockReason, RouteConfig, RouterCode, RouterPlugin, RouteState } from '../router.ts';
import { apiReply } from './api.ts';
import { nativeError, pause, readSeed, type CannedReply, type FakeControl } from './control.ts';

function capsOf(config: RouteConfig | null): RouteState['caps'] {
	const all = config !== null;
	const full = all && config.mode !== 'instance';
	return { search: all, browse: full, images: all, video: full };
}

// The same rules as RouteConfig.java, so that a form tested here behaves the same on a phone.
const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const LAST = '[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?';
const NAME = new RegExp(`^(?:${LABEL}\\.)+${LAST}$`);
const ONION = /^(?:.+\.)?[a-z2-7]{56}\.onion$/;
const LOCAL = /^(?:.+\.)?(?:localhost|local|localdomain|internal|intranet|lan|home|corp|private|home\.arpa|test|invalid)$/;
const BASE = /^https?:\/\/[^/\\?#@%\s]+(?:\/[A-Za-z0-9._~-]+)*\/?$/i;

/** The browser tests take URL.canParse away, as in an old WebView. */
function parse(text: string): URL | null {
	try {
		return new URL(text);
	} catch {
		return null;
	}
}

function validInstance(base: unknown): boolean {
	if (typeof base !== 'string' || !BASE.test(base.trim())) return false;
	const parsed = parse(base.trim());
	if (!parsed) return false;
	const { hostname, protocol } = parsed;
	if (hostname.length > 253 || !NAME.test(hostname) || LOCAL.test(hostname)) return false;
	if (hostname.endsWith('.onion')) return ONION.test(hostname);
	return hostname.endsWith('.i2p') ? protocol === 'http:' : protocol === 'https:';
}

function validRoute(c: RouteConfig | undefined): boolean {
	if (c?.mode !== 'instance') return c?.mode === 'direct';
	return validInstance(c.base) && (c.images === undefined || c.images === 'query' || c.images === 'path');
}

/** RouteConfig.privacy() in Java. */
function privacy(c: RouteConfig): number {
	return c.mode === 'direct' ? 0 : /\.(?:onion|i2p)$/i.test(new URL(c.base).hostname) ? 2 : 1;
}

function createFakeRouter() {
	let config: RouteConfig | null;
	let blocked: BlockReason | null;
	/** privacy() of what was used last. Anything that hides less has to be confirmed. */
	let guard: number;
	let epoch: number;
	let cacheMax: number;
	const listeners = { route: new Set<(s: RouteState) => void>(), picture: new Set<(s: RouteState) => void>() };
	/** File names of pictures that the phone has. */
	const here = new Set<string>();
	const running = new Map<string, (code: RouterCode) => void>();

	const control: FakeControl['router'] & { reset(): void } = {
		delayMs: 0,
		routeWaits: null,
		changeWaits: null,
		failWith: null,
		reply: null,
		handler: null,
		testCode: null,
		tested: [],
		requests: [],
		prefetched: [],
		kept: [],
		renewed: [],
		renews: false,
		cacheBytes: 0,
		reset() {
			control.delayMs = control.cacheBytes = 0;
			control.routeWaits = control.changeWaits = control.failWith = control.reply = control.handler = control.testCode = null;
			control.tested.length = control.requests.length = control.prefetched.length = control.kept.length = control.renewed.length = 0;
			control.renews = false;
			const route = readSeed().route ?? {};
			blocked = route.blocked ?? null;
			config = blocked ? null : (route.config ?? { mode: 'direct' });
			guard = config ? privacy(config) : blocked === 'unset' ? 0 : blocked === 'damaged' ? 2 : 1;
			epoch = 1;
			cacheMax = 250 * 1024 * 1024;
			cancelAll();
			here.clear();
		}
	};
	const nameIn = (url: string) => url.slice(url.lastIndexOf('/') + 1).replace(/\?.*/, '');
	// Before the page itself hears of it, as on a phone.
	globalThis.document?.addEventListener('load', ({ target }) => {
		if (!(target instanceof HTMLImageElement) || !target.src.includes('/_pf/')) return;
		const name = nameIn(target.src);
		if (here.has(name) || control.kept.some((k) => k.urls.some((u) => nameIn(u) === name))) return;
		here.add(name);
		if (config?.mode === 'instance') for (const cb of listeners.picture) cb(state());
	}, true);

	const state = (): RouteState => structuredClone({ config, blocked, epoch, caps: capsOf(config) });

	function cancelAll() {
		for (const cancel of running.values()) cancel('CANCELLED');
		running.clear();
	}

	function change(next: RouteConfig | null, reason: BlockReason | null): RouteState {
		config = next && structuredClone(next);
		blocked = reason;
		epoch++;
		cancelAll();
		const s = state();
		for (const cb of listeners.route) cb(s);
		return s;
	}

	function allowed(kind: string, url: URL): RouterCode | null {
		if (!config) return 'BLOCKED';
		const instance = config.mode === 'instance';
		switch (kind) {
			case 'api':
				if (instance) return 'NOT_ON_ROUTE';
				return url.origin === 'https://www.pinterest.com' && url.pathname.startsWith('/resource/')
					? null
					: 'NOT_ALLOWED';
			case 'instance-search':
				if (config.mode !== 'instance') return 'NOT_ON_ROUTE';
				return url.host === new URL(config.base).host ? null : 'NOT_ALLOWED';
			case 'legacy-share':
				if (instance) return 'NOT_ON_ROUTE';
				return /^https:\/\/paste\.rs\/[A-Za-z0-9.]{1,32}$/.test(url.href) ? null : 'NOT_ALLOWED';
			case 'share':
				if (instance) return 'NOT_ON_ROUTE';
				return /^https:\/\/pinfold\.deutsia\.com\/s\/[A-Za-z0-9_-]{22}$/.test(url.href) ? null : 'NOT_ALLOWED';
			case 'short-link':
				if (instance) return 'NOT_ON_ROUTE';
				return /^https:\/\/(pin\.it\/[A-Za-z0-9]+\/?|api\.pinterest\.com\/url_shortener\/[A-Za-z0-9]+\/redirect\/)$/.test(url.href) ? null : 'NOT_ALLOWED';
			default:
				return 'NOT_ALLOWED';
		}
	}

	const shares = new Map<string, string>();
	function shared(url: URL, body?: string): CannedReply {
		const kept = shares.get(url.href);
		if (body !== undefined) shares.set(url.href, kept ?? body);
		return { status: body !== undefined ? (kept ? 200 : 201) : kept ? 200 : 404, contentType: 'text/plain', body: body === undefined ? (kept ?? '') : '' };
	}

	function answer(kind: string, url: URL): CannedReply {
		switch (kind) {
			case 'api':
				return apiReply(url);
			case 'instance-search':
				return {
					status: 200,
					contentType: 'text/html; charset=UTF-8',
					body: url.searchParams.has('bookmark') ? instancePage2 : instancePage1
				};
			case 'legacy-share':
				return {
					status: 200,
					contentType: 'text/plain; charset=utf-8',
					body: JSON.stringify({ n: 'Shared collage', p: ['23292123068924021', '23292123064886823'] })
				};
			default:
				// Like the real one, which sends every link on to the address that knows it.
				if (url.hostname === 'pin.it') return { status: 308, contentType: 'text/plain', body: '', location: `https://api.pinterest.com/url_shortener/${url.pathname.split('/')[1]}/redirect/` };
				return {
					status: 302,
					contentType: 'text/html',
					body: '',
					location: 'https://www.pinterest.com/pin/23292123068924021/sent/?invite_code=x'
				};
		}
	}

	const plugin: RouterPlugin = {
		async getRoute() {
			await control.routeWaits;
			return state();
		},
		async setRoute({ config: next, confirmed }) {
			if (!validRoute(next)) throw nativeError('INVALID_ROUTE');
			if (privacy(next) < guard && confirmed !== true) throw nativeError('NEEDS_CONFIRM');
			await control.changeWaits;
			guard = privacy(next);
			return change(next.mode === 'direct' ? next : { ...next, base: next.base.trim().replace(/\/$/, ''), images: next.images ?? 'query' }, null);
		},
		async block({ reason }) {
			guard = Math.max(guard, reason === 'unset' ? 0 : reason === 'damaged' ? 2 : 1);
			return change(null, reason);
		},
		async testRoute({ id, config: tested, confirmed }) {
			const refused = (code: RouterCode) => ({ ok: false, code, ms: 0, images: null });
			if (tested.mode === 'direct' || !validRoute(tested)) return refused('INVALID_ROUTE');
			// The test itself would show the real address.
			if (privacy(tested) < guard && confirmed !== true) return refused('NEEDS_CONFIRM');
			control.tested.push(tested.base);
			const cancelled = new Promise<RouterCode>((done) => id && running.set(id, done));
			const stopped = await Promise.race([pause(control.delayMs), cancelled]);
			if (id) running.delete(id);
			if (stopped) return refused(stopped);
			return { ok: control.testCode === null, code: control.testCode, ms: control.delayMs, images: control.testCode ? null : 'query' };
		},
		request({ id, kind, url, body }) {
			return new Promise((resolve, reject) => {
				const startEpoch = epoch;
				running.set(id, (code) => reject(nativeError(code)));
				const run = async () => {
					const target = parse(url);
					if (!target) throw nativeError('NOT_ALLOWED');
					const refused = allowed(kind, target);
					if (refused) throw nativeError(refused);
					control.requests.push({ kind, url });
					await pause(control.delayMs);
					if (control.failWith) throw nativeError(control.failWith);
					const special = control.handler?.({ kind, url: target }) ?? null;
					if (typeof special === 'string') throw nativeError(special);
					const r = special ?? control.reply ?? (kind === 'share' ? shared(target, body) : answer(kind, target));
					return {
						status: r.status,
						contentType: r.contentType ?? 'application/json',
						body: r.body ?? '',
						location: r.location ?? null,
						epoch: startEpoch
					};
				};
				run()
					.then(resolve, reject)
					.finally(() => running.delete(id));
			});
		},
		async cancel({ id }) {
			running.get(id)?.('CANCELLED');
			running.delete(id);
		},
		async prefetch({ urls }) {
			control.prefetched.push(...urls);
		},
		async keep(o) {
			control.kept.push(structuredClone(o));
		},
		async renew({ url }) {
			if (config?.mode !== 'direct') return { changed: false };
			control.renewed.push(url);
			return { changed: control.renews };
		},
		cacheInfo: async () => ({ bytes: control.cacheBytes, maxBytes: cacheMax }),
		async setCache({ maxBytes }) {
			if (maxBytes !== undefined) cacheMax = maxBytes;
		},
		clearCache: async () => void (control.cacheBytes = 0),
		async addListener(event: 'route' | 'picture', cb: (s: RouteState) => void) {
			listeners[event].add(cb);
			return {
				async remove() {
					listeners[event].delete(cb);
				}
			};
		}
	};
	control.reset();
	return { plugin, control };
}

const router = /* @__PURE__ */ createFakeRouter();
export const fakeRouter = /* @__PURE__ */ (() => router.plugin)();
export const routerControl = /* @__PURE__ */ (() => router.control)();
