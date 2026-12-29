import { isNumericId, isOpaqueId } from './ids.ts';
import type { ImageRef, ImageSet, PinId, VideoRef } from './types.ts';

export type ImageUse = 'tile' | 'detail' | 'full';

const IMAGE_HOSTS = new Set(['i.pinimg.com', 's.pinimg.com']);
const SAFE_PATH = /^\/[A-Za-z0-9._~%!$'()*+,;=:@/-]+$/;

function parse(raw: string, base?: string): URL | null {
	// URL.canParse is missing from WebView 111 to 119.
	try {
		return new URL(raw, base);
	} catch {
		return null;
	}
}

function ownImage(u: URL): string | null {
	if (!IMAGE_HOSTS.has(u.hostname) || u.port !== '' || u.username !== '' || u.password !== '') return null;
	return SAFE_PATH.test(u.pathname) ? `https://${u.hostname}${u.pathname}` : null;
}

/** https://i.pinimg.com/a/b.jpg -> /_pf/i.pinimg.com/a/b.jpg ; '' if the host is not allowed */
export function mediaUrl(canonical: string): string {
	const u = parse(canonical);
	const image = u?.protocol === 'https:' ? ownImage(u) : null;
	return image ? `/_pf/${image.slice('https://'.length)}` : '';
}

/**
 * The https pinimg address behind an image string, or null. Unwraps what old versions stored:
 * `<any host>/image_proxy.php?url=<plain or encoded>` and `<any host>/i.pinimg.com/...`.
 * The wrapping host is never used.
 */
export function canonicalImageUrl(raw: string): string | null {
	if (typeof raw !== 'string') return null;
	let text = raw.trim();
	for (let depth = 0; depth < 4 && text !== ''; depth++) {
		if (/^https?%3a/i.test(text)) {
			try {
				text = decodeURIComponent(text);
			} catch {
				return null;
			}
		}
		if (/^[is]\.pinimg\.com\//i.test(text)) text = `https://${text}`;
		const u = parse(text, 'https://wrapped.invalid');
		if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:')) return null;
		if (IMAGE_HOSTS.has(u.hostname)) return ownImage(u);
		const inPath = /^\/(?:_pf\/)?([is]\.pinimg\.com\/.+)$/.exec(u.pathname);
		if (inPath) text = `https://${inPath[1]}`;
		else if (u.pathname.endsWith('/image_proxy.php')) text = (u.searchParams.get('url') ?? '').trim();
		else return null;
	}
	return null;
}

/** Old saved pins have no measured width. The address then says which size it is. */
function widthOf(ref: ImageRef): number {
	if (ref.w > 0) return ref.w;
	const named = /^https:\/\/[^/]+\/(\d+)x\//.exec(ref.url);
	return named ? Number(named[1]) : Infinity;
}

/** Some originals are HEIC, which no WebView shows. Their other sizes are JPEG. */
export const canShow = (ref: ImageRef): boolean => !/\.hei[cf]$/i.test(ref.url);

export function pickImage(set: ImageSet, cssWidth: number, dpr: number, use: ImageUse, lessData: boolean): ImageRef {
	const sizes = set.sizes.filter(canShow);
	const largest = sizes.at(-1) ?? set.sizes.at(-1) ?? set.original ?? { url: '', w: 0, h: 0 };
	if (use === 'full') return !lessData && set.original && canShow(set.original) ? set.original : largest;
	const wanted = lessData ? Math.min(cssWidth * dpr, use === 'tile' ? 236 : 474) : cssWidth * dpr;
	return sizes.find((s) => widthOf(s) >= wanted) ?? largest;
}

export function originalGuess(set: ImageSet): string | null {
	if (set.original) return set.original.url;
	const sized = /^(https:\/\/i\.pinimg\.com)\/\d+x\/(.+)$/;
	const from = set.sizes.findLast((s) => sized.test(s.url));
	return from ? from.url.replace(sized, '$1/originals/$2') : null;
}

/**
 * Files to download, best first. Most answers list only a stream, but Pinterest keeps the same video as a plain file
 * beside it, under one of two names. A stream called _v2 has its files under the name without that. A guess may be refused.
 */
export function videoFiles(video: VideoRef | null): string[] {
	if (!video) return [];
	if (video.type === 'mp4') return [video.url];
	const m = /^(https:\/\/v1\.pinimg\.com\/videos\/[a-z]+)\/hls\/([\w/-]+)\.m3u8$/.exec(video.url);
	if (!m) return [];
	return [...new Set([m[2].replace(/_v2$/, ''), m[2]])].flatMap((name) => [`${m[1]}/expMp4/${name}_720w.mp4`, `${m[1]}/720p/${name}.mp4`]);
}

/** Stands for a colour that nobody told. Instances never tell one. */
export const NO_COLOR = '#808080';
export function safeColor(raw: unknown): string {
	return typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : NO_COLOR;
}

const PRIVATE_NAME = /\.(?:localhost|localdomain|local|internal|intranet|private|lan|home|corp|home\.arpa|invalid|test)$/;

export function safeLink(raw: unknown): string | null {
	const u = typeof raw === 'string' && raw.length <= 4096 ? parse(raw) : null;
	if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:') || u.username !== '' || u.password !== '') return null;
	// The parser has already turned every spelling of an IPv4 address into the dotted one.
	const host = u.hostname.replace(/\.+$/, '');
	if (!host.includes('.') || host.startsWith('[') || /^[\d.]+$/.test(host)) return null;
	return PRIVATE_NAME.test(host) ? null : u.href;
}

const TRACKING =
	/^(?:utm_.*|fbclid|gclid|gclsrc|gbraid|wbraid|dclid|msclkid|yclid|ttclid|twclid|mc_[ce]id|igshid|igsh|epik|pp|_hsenc|_hsmi|mkt_tok|srsltid|recip_id|newsletter.*)$/i;

export function cleanLink(url: string): string {
	const u = parse(url);
	if (!u) return url;
	// Works on the text, because URLSearchParams would also rewrite the parts that stay.
	const parts = u.search.slice(1).split('&');
	const kept = parts.filter((p) => !TRACKING.test(decoded(p.split('=', 1)[0])));
	if (kept.length < parts.length) u.search = kept.join('&');
	return u.href;
}

export type PinterestTarget =
	| { kind: 'pin'; id: PinId } | { kind: 'board'; username: string; slug: string }
	| { kind: 'profile'; username: string } | { kind: 'search'; query: string; type?: 'videos' | 'boards' | 'people' } | { kind: 'short'; url: string };

const NOT_PEOPLE = new Set([
	'about', 'amp', 'business', 'categories', 'discover', 'explore', 'ideas', 'login', 'logout', 'news_hub', 'oauth',
	'offsite', 'password', 'pin', 'pin-builder', 'resource', 'search', 'secure', 'settings', 'shopping', 'signup',
	'source', 'terms', 'today', 'topics', 'videos'
]);
/** What Pinterest calls the kinds of results. Any other one is shown as pictures. */
const SEARCH_KINDS = new Map<string, 'videos' | 'boards' | 'people'>([['videos', 'videos'], ['boards', 'boards'], ['users', 'people']]);
const PROFILE_TABS = new Set(['pins', 'boards', 'followers', 'following']);

function decoded(part: string): string {
	try {
		return decodeURIComponent(part);
	} catch {
		return part;
	}
}

// Not after "/", "@" or "=", so a Pinterest address inside another site's address does not count.
const IN_TEXT = /(?<![\w./@=&?%#-])(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:pinterest\.[a-z.]{2,6}|pin\.it)\/[^\s<>"]*/i;
// www, m, and country or language names. help. and developers. hold no pins.
const PINTEREST_HOST = /^(?:(?:www|m|[a-z]{2}(?:-[a-z]{2})?)\.)?pinterest\.[a-z]{2,3}(?:\.[a-z]{2})?$/;

export function parsePinterestLink(text: string): PinterestTarget | null {
	const found = IN_TEXT.exec(text.slice(0, 5000))?.[0].replace(/[.,;:!?)\]}'*»”’]+$/, '');
	const u = found ? parse(/^https?:\/\//i.test(found) ? found : `https://${found}`) : null;
	if (!u) return null;
	const parts = u.pathname.split('/').filter(Boolean).map(decoded);
	if (u.hostname === 'pin.it') {
		return /^[A-Za-z0-9]+$/.test(parts[0] ?? '') ? { kind: 'short', url: `https://pin.it/${parts[0]}` } : null;
	}
	if (!PINTEREST_HOST.test(u.hostname) || parts.length === 0) return null;
	const [first, second = ''] = parts;
	switch (first.toLowerCase()) {
		case 'pin': {
			const titled = /--(\d{1,25}|e1_[\w-]+)$/.exec(second);
			const id = isOpaqueId(second) ? second : (titled?.[1] ?? second);
			return isOpaqueId(id) || isNumericId(id) ? { kind: 'pin', id } : null;
		}
		case 'search': {
			const query = u.searchParams.get('q')?.trim();
			const type = SEARCH_KINDS.get(second.toLowerCase());
			return query ? { kind: 'search', query, ...(type && { type }) } : null;
		}
		case 'ideas':
			// /ideas/cottage-garden/912345678901/
			return isNumericId(parts[2]) ? { kind: 'search', query: second.replaceAll('-', ' ') } : null;
	}
	if (NOT_PEOPLE.has(first.toLowerCase()) || first.startsWith('_') || /[/\\\s\u0000-\u001f]/.test(first + second)) return null;
	if (second === '' || second.startsWith('_') || PROFILE_TABS.has(second)) return { kind: 'profile', username: first };
	return { kind: 'board', username: first, slug: second };
}
