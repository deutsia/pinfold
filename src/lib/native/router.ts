/** Where pictures come from: Pinterest itself, or one Binternet instance. */
export type RouteConfig =
	| { mode: 'direct' }
	/** `images` is the form of its picture addresses. When it is left out or wrong, the first search corrects it. */
	| { mode: 'instance'; base: string; images?: ImageForm };
export type ImageForm = 'query' | 'path';
export type BlockReason = 'unset' | 'damaged' | 'retired-instance';
export interface RouteState {
	config: RouteConfig | null;      // null when blocked
	blocked: BlockReason | null;
	epoch: number;
	caps: { search: boolean; browse: boolean; images: boolean; video: boolean };
}
export type RequestKind = 'api' | 'instance-search' | 'legacy-share' | 'short-link' | 'share';
export interface RouterPlugin {
	getRoute(): Promise<RouteState>;
	/** Validates natively. Rejects INVALID_ROUTE, or NEEDS_CONFIRM when it hides less than what was used last. Then nothing changes. */
	setRoute(o: { config: RouteConfig; confirmed?: boolean }): Promise<RouteState>;
	block(o: { reason: BlockReason }): Promise<RouteState>;
	/**
	 * One small search through the given instance and one of the pictures it finds, without switching to it. When three of
	 * them do not come it is NO_PICTURES. An error of the server is TOO_MANY or SERVER_ERROR. NEEDS_CONFIRM as above.
	 * cancel() takes the id, too.
	 */
	testRoute(o: { id?: string; config: RouteConfig; confirmed?: boolean }): Promise<{ ok: boolean; code: RouterCode | null; ms: number; images: ImageForm | null }>;
	/** Resolves for every HTTP status. Rejects only with a RouterCode. */
	request(o: { id: string; kind: RequestKind; url: string; /** Only for `share`: sends this text with PUT. */ body?: string }): Promise<{
		status: number; contentType: string; body: string; location: string | null; epoch: number;
	}>;
	cancel(o: { id: string }): Promise<void>;
	/** Fills the disk cache. Resolves when queued; failures are ignored. */
	prefetch(o: { urls: string[] }): Promise<void>;
	/**
	 * Fetches copies of saved pictures in the background. They are shown whenever one of their sizes is asked for, also
	 * without a connection. With `all` these are the only ones wanted, so other copies are deleted. What was given before an
	 * instance was turned on or off is not fetched then: such a picture gets its copy when it is on the screen.
	 */
	keep(o: { urls: string[]; all?: boolean }): Promise<void>;
	/**
	 * Call it when the user opens a picture. Without an instance, a copy that one has sent, or that is too small, is
	 * replaced by Pinterest's own.
	 * Resolves once that is done or has failed, with whether the copy looks different now.
	 */
	renew(o: { url: string }): Promise<{ changed: boolean }>;
	cacheInfo(): Promise<{ bytes: number; maxBytes: number }>;
	setCache(o: { maxBytes?: number; clearOnStart?: boolean }): Promise<void>;
	clearCache(): Promise<void>;
	addListener(e: 'route', cb: (s: RouteState) => void): Promise<{ remove(): Promise<void> }>;
	/** The instance that is on has sent a whole picture. Copies on the phone don't count. */
	addListener(e: 'picture', cb: () => void): Promise<{ remove(): Promise<void> }>;
}
export type RouterCode =
	| 'BLOCKED' | 'NOT_ALLOWED' | 'NOT_ON_ROUTE' | 'ROUTE_DOWN' | 'OFFLINE' | 'TIMEOUT'
	| 'CANCELLED' | 'TOO_LARGE' | 'BAD_CONTENT' | 'TLS' | 'INVALID_ROUTE' | 'NEEDS_CONFIRM' | 'IO'
	/** An error of the server, from testRoute() and when a file is fetched. */
	| 'TOO_MANY' | 'SERVER_ERROR'
	/** Only from testRoute(). */
	| 'NO_PICTURES';
