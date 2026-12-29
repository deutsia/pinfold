import { codeOf, Router, type NativeCode, type RequestKind } from '../native/index.ts';
import { ApiError, type FailureKind } from './types.ts';

const KIND_OF_CODE: Partial<Record<NativeCode, FailureKind>> = {
	OFFLINE: 'offline',
	ROUTE_DOWN: 'route-down',
	// The handshake failed: nobody trustworthy is there.
	TLS: 'route-down',
	BLOCKED: 'route-blocked',
	INVALID_ROUTE: 'route-blocked',
	NEEDS_CONFIRM: 'route-blocked',
	NOT_ON_ROUTE: 'not-on-route',
	// Our own addresses are always allowed, so this is a redirect to a login or check page elsewhere.
	NOT_ALLOWED: 'refused',
	TOO_LARGE: 'unreadable',
	BAD_CONTENT: 'unreadable',
	TOO_MANY: 'refused',
	SERVER_ERROR: 'refused',
	TIMEOUT: 'timeout',
	// The connection broke off. The request may have left the phone, so this must not claim "nothing was sent".
	IO: 'timeout',
	CANCELLED: 'cancelled'
};

/** Turns anything thrown into an ApiError. */
export function toApiError(e: unknown): ApiError {
	if (e instanceof ApiError) return e;
	const code = codeOf(e);
	return new ApiError((code && KIND_OF_CODE[code]) ?? 'unreadable');
}

/** For 403 and server errors, how long "Try again" stays locked. An instance is often back after a moment. */
const PAUSE_MS = 30_000;
export const INSTANCE_PAUSE_MS = 5000;

/** The router does not pass on Retry-After, so the pause is a fixed one. */
export function refused(status: number): ApiError {
	const wait = status === 429 ? 60_000 : status === 403 || status >= 500 ? PAUSE_MS : 0;
	return new ApiError('refused', status, wait);
}

const session = Math.random().toString(36).slice(2);
let count = 0;

export interface Reply { status: number; body: string }

export function send(kind: RequestKind, url: string, signal?: AbortSignal, body?: string): Promise<Reply> {
	return new Promise<Reply>((resolve, reject) => {
		if (signal?.aborted) return reject(new ApiError('cancelled'));
		const id = `${session}-${++count}`;
		const stop = () => {
			reject(new ApiError('cancelled'));
			Router.cancel({ id }).catch(() => {});
		};
		signal?.addEventListener('abort', stop, { once: true });
		Router.request(body === undefined ? { id, kind, url } : { id, kind, url, body })
			.then(resolve, (e: unknown) => reject(toApiError(e)))
			.finally(() => signal?.removeEventListener('abort', stop));
	});
}

type Rec = Record<string, unknown>;
export const rec = (v: unknown): Rec => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Rec) : {});

/** encodeURIComponent throws on half a surrogate pair, which a cut-off emoji leaves behind. */
const encode = (text: string) => encodeURIComponent(text.replace(/[\uD800-\uDFFF]/gu, '\uFFFD'));

export const path = (...parts: string[]) => `/${parts.map((p) => `${encode(p)}/`).join('')}`;
export const searchPath = (scope: string, q: string) => `/search/${scope}/?q=${encode(q)}`;

export function resourceUrl(resource: string, sourceUrl: string, options: Rec): string {
	const data = JSON.stringify({ options });
	return `https://www.pinterest.com/resource/${resource}/get/?source_url=${encode(sourceUrl)}&data=${encode(data)}`;
}

const RESOURCE_GONE = 51;
const LOGIN_REQUIRED = 20;

function failure(status: number, code: unknown): ApiError {
	if (code === RESOURCE_GONE) return new ApiError('unreadable', status);
	if (code === LOGIN_REQUIRED) return refused(status);
	if (status === 404 || status === 410) return new ApiError('not-found', status);
	if ([401, 403, 412, 429].includes(status) || status >= 500 || (status >= 300 && status < 400)) return refused(status);
	return new ApiError('unreadable', status);
}

export interface Answer { data: unknown; next: string | null }

/** Reads the frame around every resource answer. Throws ApiError for each known way of failing. */
export function readAnswer({ status, body }: Reply): Answer {
	let json: Rec;
	try {
		json = rec(JSON.parse(body));
	} catch {
		// Resources answer in JSON. HTML with status 200 is a login or bot-check page.
		if (status === 200) throw /^\s*</.test(body) ? refused(status) : new ApiError('unreadable', status);
		// A 404 that is not from the resource says nothing about the thing asked for.
		throw status === 404 ? new ApiError('unreadable', status) : failure(status, null);
	}
	const response = rec(json.resource_response);
	const error = rec(response.error ?? rec(rec(json.body).response).error);
	const failed = Object.keys(error).length > 0 || response.status === 'failure';
	if (failed || status < 200 || status > 299) {
		const inner = error.http_status ?? response.http_status;
		const known = typeof inner === 'number' && inner >= 300;
		throw failure(known ? inner : status, error.code ?? response.code);
	}
	if (response.data === undefined || response.data === null) throw new ApiError('unreadable', status);
	const mark = response.bookmark;
	return { data: response.data, next: typeof mark === 'string' && mark !== '' && mark !== '-end-' ? mark : null };
}

export interface Opts { signal?: AbortSignal; cursor?: string | null }

/** One resource request, answered by `read`. Whatever goes wrong comes out as an ApiError. */
export async function ask<T>(
	resource: string,
	sourceUrl: string,
	options: Rec,
	o: Opts | undefined,
	read: (a: Answer) => T
): Promise<T> {
	const all = o?.cursor ? { ...options, bookmarks: [o.cursor] } : options;
	const reply = await send('api', resourceUrl(resource, sourceUrl, all), o?.signal);
	try {
		return read(readAnswer(reply));
	} catch (e) {
		throw toApiError(e);
	}
}
