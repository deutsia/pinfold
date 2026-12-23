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

const validHost = (h: unknown) => typeof h === 'string' && /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(h);
const validPort = (p: unknown) => Number.isInteger(p) && (p as number) > 0 && (p as number) < 65536;

function validInstance(base: unknown): boolean {
	if (typeof base !== 'string' || !/^https?:\/\//i.test(base) || !URL.canParse(base)) return false;
	const u = new URL(base);
	const hidden = /\.(onion|i2p)$/.test(u.hostname);
	return (
		(u.protocol === 'https:' || hidden) &&
		u.username === '' &&
		u.password === '' &&
		u.search === '' &&
		u.hash === '' &&
		u.hostname.includes('.') &&
		!/^[\d.]+$/.test(u.hostname)
	);
}

function validRoute(c: RouteConfig | undefined): boolean {
	switch (c?.mode) {
		case 'direct':
			return true;
		case 'tor':
			return validPort(c.port);
		case 'proxy':
			return (c.type === 'socks5' || c.type === 'http') && validHost(c.host) && validPort(c.port);
		case 'instance':
			return validInstance(c.base) && (c.images === 'query' || c.images === 'path');
		default:
			return false;
	}
}

function createFakeRouter() {
	let config: RouteConfig | null;
	let blocked: BlockReason | null;
	let epoch: number;
	let cacheMax: number;
	const listeners = new Set<(s: RouteState) => void>();
	const running = new Map<string, (code: RouterCode) => void>();

	const control: FakeControl['router'] & { reset(): void } = {
		delayMs: 0,
		failWith: null,
		reply: null,
		handler: null,
		testCode: null,
		requests: [],
		prefetched: [],
		reset() {
			control.delayMs = 0;
			control.failWith = control.reply = control.handler = control.testCode = null;
			control.requests.length = control.prefetched.length = 0;
			const route = readSeed().route ?? {};
			blocked = route.blocked ?? null;
			config = blocked ? null : (route.config ?? { mode: 'direct' });
			epoch = 1;
			cacheMax = 250 * 1024 * 1024;
			cancelAll();
		}
	};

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
		for (const cb of listeners) cb(s);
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
			case 'short-link':
				if (instance) return 'NOT_ON_ROUTE';
				return /^https:\/\/pin\.it\/[A-Za-z0-9]+\/?$/.test(url.href) ? null : 'NOT_ALLOWED';
			default:
				return 'NOT_ALLOWED';
		}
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
				return {
					status: 302,
					contentType: 'text/html',
					body: '',
					location: 'https://www.pinterest.com/pin/23292123068924021/sent/?invite_code=x'
				};
		}
	}

	const plugin: RouterPlugin = {
		getRoute: async () => state(),
		async setRoute({ config: next, confirmDirect }) {
			if (!validRoute(next)) throw nativeError('INVALID_ROUTE');
			const leaving = config ? config.mode !== 'direct' : blocked !== 'unset';
			if (next.mode === 'direct' && leaving && confirmDirect !== true) throw nativeError('NEEDS_CONFIRM');
			return change(next, null);
		},
		block: async ({ reason }) => change(null, reason),
		async testRoute({ config: tested }) {
			if (!validRoute(tested)) return { ok: false, code: 'INVALID_ROUTE', ms: 0 };
			await pause(control.delayMs);
			return { ok: control.testCode === null, code: control.testCode, ms: control.delayMs };
		},
		request({ id, kind, url }) {
			return new Promise((resolve, reject) => {
				const startEpoch = epoch;
				running.set(id, (code) => reject(nativeError(code)));
				const run = async () => {
					if (!URL.canParse(url)) throw nativeError('NOT_ALLOWED');
					const target = new URL(url);
					const refused = allowed(kind, target);
					if (refused) throw nativeError(refused);
					control.requests.push({ kind, url });
					await pause(control.delayMs);
					if (control.failWith) throw nativeError(control.failWith);
					const special = control.handler?.({ kind, url: target }) ?? null;
					if (typeof special === 'string') throw nativeError(special);
					const r = special ?? control.reply ?? answer(kind, target);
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
		cacheInfo: async () => ({ bytes: 0, maxBytes: cacheMax }),
		async setCache({ maxBytes }) {
			if (maxBytes !== undefined) cacheMax = maxBytes;
		},
		clearCache: async () => {},
		async addListener(_event, cb) {
			listeners.add(cb);
			return {
				async remove() {
					listeners.delete(cb);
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
