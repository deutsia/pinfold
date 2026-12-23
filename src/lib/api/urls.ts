// canonicalImageUrl and mediaUrl are complete. The rest works well enough for J2 and J3 to build on; J1 finishes it.
import type { ImageRef, ImageSet, PinId } from './types.ts';

export type ImageUse = 'tile' | 'detail' | 'full';

const IMAGE_HOSTS = new Set(['i.pinimg.com', 's.pinimg.com']);
const SAFE_PATH = /^\/[A-Za-z0-9._~%!$'()*+,;=:@/-]+$/;

function parse(raw: string, base?: string): URL | null {
	return URL.canParse(raw, base) ? new URL(raw, base) : null;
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

export function pickImage(set: ImageSet, cssWidth: number, dpr: number, use: ImageUse, lessData: boolean): ImageRef {
	const largest = set.sizes[set.sizes.length - 1];
	if (use === 'full') return (lessData ? null : set.original) ?? largest;
	const wanted = lessData ? Math.min(cssWidth * dpr, use === 'tile' ? 236 : 474) : cssWidth * dpr;
	return set.sizes.find((s) => s.w >= wanted) ?? largest;
}

export function originalGuess(set: ImageSet): string | null {
	const from = set.sizes.find((s) => s.url.includes('/736x/'));
	return from ? from.url.replace('/736x/', '/originals/') : null;
}

export function safeColor(raw: unknown): string {
	return typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : '#808080';
}

export function safeLink(raw: unknown): string | null {
	const u = typeof raw === 'string' ? parse(raw) : null;
	if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:') || u.username !== '' || u.password !== '') return null;
	const host = u.hostname.replace(/\.$/, '');
	if (!host.includes('.') || host.startsWith('[') || /^[\d.]+$/.test(host)) return null;
	return /\.(localhost|local|internal|lan|home|corp|intranet|home\.arpa|invalid|test)$/.test(host) ? null : u.href;
}

export function cleanLink(url: string): string {
	const u = parse(url);
	if (!u) return url;
	for (const key of [...u.searchParams.keys()]) {
		if (/^(utm_.*|fbclid|gclid|dclid|msclkid|mc_[ce]id|igshid|epik|pp)$/i.test(key)) u.searchParams.delete(key);
	}
	return u.href;
}

export type PinterestTarget =
	| { kind: 'pin'; id: PinId } | { kind: 'board'; username: string; slug: string }
	| { kind: 'profile'; username: string } | { kind: 'search'; query: string } | { kind: 'short'; url: string };

const NOT_PEOPLE = new Set(['search', 'settings', 'ideas', 'today', 'categories', 'topics', 'resource', 'login', 'business', '_']);

function decoded(part: string): string {
	try {
		return decodeURIComponent(part);
	} catch {
		return part;
	}
}

export function parsePinterestLink(text: string): PinterestTarget | null {
	const found = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:pinterest\.[a-z.]{2,6}|pin\.it)\/[^\s<>"]*/i.exec(text)?.[0];
	const u = found ? parse(/^https?:\/\//i.test(found) ? found : `https://${found}`) : null;
	if (!u) return null;
	const parts = u.pathname.split('/').filter(Boolean).map(decoded);
	if (u.hostname === 'pin.it') {
		return /^[A-Za-z0-9]+$/.test(parts[0] ?? '') ? { kind: 'short', url: `https://pin.it/${parts[0]}` } : null;
	}
	if (!/^(?:[a-z0-9-]+\.)?pinterest\.[a-z]{2,3}(?:\.[a-z]{2})?$/.test(u.hostname) || parts.length === 0) return null;
	if (parts[0] === 'pin') {
		const id = /^(?:.*--)?(\d{1,25})$/.exec(parts[1] ?? '')?.[1];
		return id ? { kind: 'pin', id } : null;
	}
	if (parts[0] === 'search') {
		const query = u.searchParams.get('q')?.trim();
		return query ? { kind: 'search', query } : null;
	}
	if (NOT_PEOPLE.has(parts[0].toLowerCase())) return null;
	if (parts.length === 1 || parts[1].startsWith('_') || parts[1] === 'pins') return { kind: 'profile', username: parts[0] };
	return { kind: 'board', username: parts[0], slug: parts[1] };
}
