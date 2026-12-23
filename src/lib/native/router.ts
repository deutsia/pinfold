export type RouteConfig =
	| { mode: 'direct' }
	| { mode: 'tor'; port: number }
	| { mode: 'proxy'; type: 'socks5' | 'http'; host: string; port: number }
	| { mode: 'instance'; base: string; images: 'query' | 'path' };
export type BlockReason = 'unset' | 'damaged' | 'retired-instance';
export interface RouteState {
	config: RouteConfig | null;      // null when blocked
	blocked: BlockReason | null;
	epoch: number;
	caps: { search: boolean; browse: boolean; images: boolean; video: boolean };
}
export type RequestKind = 'api' | 'instance-search' | 'legacy-share' | 'short-link';
export interface RouterPlugin {
	getRoute(): Promise<RouteState>;
	/** Validates natively. Rejects INVALID_ROUTE and keeps the old route. */
	setRoute(o: { config: RouteConfig; confirmDirect?: boolean }): Promise<RouteState>;
	block(o: { reason: BlockReason }): Promise<RouteState>;
	/** One small request through the given route, without switching to it. */
	testRoute(o: { config: RouteConfig }): Promise<{ ok: boolean; code: RouterCode | null; ms: number }>;
	/** Resolves for every HTTP status. Rejects only with a RouterCode. */
	request(o: { id: string; kind: RequestKind; url: string }): Promise<{
		status: number; contentType: string; body: string; location: string | null; epoch: number;
	}>;
	cancel(o: { id: string }): Promise<void>;
	/** Fills the disk cache. Resolves when queued; failures are ignored. */
	prefetch(o: { urls: string[] }): Promise<void>;
	cacheInfo(): Promise<{ bytes: number; maxBytes: number }>;
	setCache(o: { maxBytes?: number; clearOnStart?: boolean }): Promise<void>;
	clearCache(): Promise<void>;
	addListener(e: 'route', cb: (s: RouteState) => void): Promise<{ remove(): Promise<void> }>;
}
export type RouterCode =
	| 'BLOCKED' | 'NOT_ALLOWED' | 'NOT_ON_ROUTE' | 'ROUTE_DOWN' | 'OFFLINE' | 'TIMEOUT'
	| 'CANCELLED' | 'TOO_LARGE' | 'BAD_CONTENT' | 'TLS' | 'INVALID_ROUTE' | 'NEEDS_CONFIRM' | 'IO';
