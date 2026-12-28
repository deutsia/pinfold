import { refused, type Reply } from './request.ts';
import { ApiError, type ImageRef, type Page, type PersonRef, type Pin } from './types.ts';
import { canonicalImageUrl, parsePinterestLink, safeColor } from './urls.ts';

/** Marks our own cursors, so one from Pinterest is never sent to an instance or the other way round. */
const CURSOR = 'instance:';
export const isInstanceCursor = (cursor: string) => cursor.startsWith(CURSOR);

// The page comes from a stranger. Every repeat below has a limit, so that no page can stall the app.
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function plain(html: string): string {
	return html.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|lt|gt|quot|apos));/gi, (whole, dec, hex, name) => {
		if (name) return NAMED[(name as string).toLowerCase()];
		const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
		return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
	});
}

function attribute(tag: string, name: string): string {
	const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag);
	return m ? plain(m[1] ?? m[2] ?? m[3]) : '';
}

export function instanceSearchUrl(base: string, q: string, cursor: string | null): string {
	const params = new URLSearchParams({ q });
	if (cursor && isInstanceCursor(cursor)) {
		for (const [k, v] of new URLSearchParams(cursor.slice(CURSOR.length))) params.set(k, v);
	}
	return `${base.replace(/\/+$/, '')}/search.php?${params}`;
}

function uploader(result: string): PersonRef | null {
	const m = /(<a\b[^<>]{0,1000}\buploader\b[^<>]{0,1000}>)([^<]{0,500})/i.exec(result);
	const target = m && parsePinterestLink(attribute(m[1], 'href'));
	return m && target?.kind === 'profile'
		? { username: target.username, name: plain(m[2]).trim() || target.username, avatar: null }
		: null;
}

function parseResult(result: string): Pin | null {
	const url = canonicalImageUrl(attribute(/<img\b[^<>]{0,4000}>/i.exec(result)?.[0] ?? '', 'src'));
	const hash = url && /^https:\/\/i\.pinimg\.com\/.*\/([0-9a-f]{32})\.[a-z0-9]+$/i.exec(url)?.[1];
	if (!url || !hash) return null;
	const ref = { url, w: 0, h: 0 };
	return {
		id: `img_${hash.toLowerCase()}`,
		title: '', description: '', alt: '',
		image: { sizes: [ref], original: url.includes('/originals/') ? ref : null },
		slides: [],
		gif: /\.gif$/i.test(url) ? ref : null,
		video: null,
		color: safeColor(null),
		link: null, board: null,
		author: uploader(result),
		createdAt: null,
		aiMarked: false, shopping: false, tags: []
	};
}

/** Versions of Binternet with pages of their own: every picture on them that is Pinterest's is a result. */
function anyPictures(html: string): Pin[] {
	const pins = new Map<string, Pin>();
	for (const [tag] of html.matchAll(/<img\b[^<>]{0,8000}>/gi)) {
		const pin = parseResult(tag);
		if (!pin || pins.has(pin.id)) continue;
		// The measures are those of the original. The shape is the same for every size.
		const [w, h] = ['width', 'height'].map((name) => Number(attribute(tag, name)) || 0);
		const known = w > 0 && h > 0 && w <= 30_000 && h <= 30_000;
		const sized = (url: string): ImageRef => {
			const width = url.includes('/originals/') ? w : Number(/^https:\/\/i\.pinimg\.com\/(\d{2,4})x\//.exec(url)?.[1] ?? 0);
			return known && width > 0 ? { url, w: width, h: Math.round((width * h) / w) } : { url, w: 0, h: 0 };
		};
		const file = pin.id.slice('img_'.length);
		const urls = [pin.image.sizes[0].url, ...attribute(tag, 'srcset').split(/,\s+/).slice(0, 10).map((s) => canonicalImageUrl(s.trim().split(/\s/)[0]))]
			.filter((url) => url !== null && url.toLowerCase().includes(file)) as string[];
		const refs = [...new Set(urls)].map(sized);
		const alt = attribute(tag, 'alt').trim().slice(0, 500);
		pins.set(pin.id, {
			...pin,
			alt: /^pinterest image$/i.test(alt) ? '' : alt,
			image: { sizes: refs, original: refs.find((r) => r.url.includes('/originals/')) ?? null }
		});
	}
	return [...pins.values()];
}

function nextCursor(html: string, marked: boolean): string | null {
	for (const [tag] of html.matchAll(/<a\b[^<>]{0,8000}>/gi)) {
		// There, other links lead to the page that is open.
		if (marked && attribute(tag, 'rel').toLowerCase() !== 'next') continue;
		const query = /search\.php\?([^#]*)/.exec(attribute(tag, 'href'))?.[1];
		const params = new URLSearchParams(query ?? '');
		const bookmark = params.get('bookmark');
		if (!bookmark || bookmark === '-end-') continue;
		const kept = new URLSearchParams({ bookmark });
		// Without the token the instance answers later pages with nothing.
		const token = params.get('csrftoken');
		if (token) kept.set('csrftoken', token);
		return CURSOR + kept;
	}
	return null;
}

/** Binternet's search.php. A page with neither results nor a search of its own is a check page or another site, whatever its size. */
export function readInstancePage({ status, body }: Reply): Page<Pin> {
	if (status !== 200) throw refused(status);
	if (!/\bclass\s{0,9}=\s{0,9}["']?[^"'<>]{0,200}\bimg-(?:container|result)\b/i.test(body)) {
		const items = anyPictures(body);
		if (items.length === 0 && !/<form\b[^<>]{0,1000}\bsearch\.php\b/i.test(body)) throw refused(status);
		return { items, next: items.length > 0 ? nextCursor(body, true) : null };
	}
	const results = body.split(/<[a-z]{1,10}\b[^<>]{0,200}\bimg-result\b[^<>]{0,200}>/i).slice(1);
	const pins = new Map<string, Pin>();
	for (const result of results) {
		const pin = parseResult(result);
		if (pin && !pins.has(pin.id)) pins.set(pin.id, pin);
	}
	if (results.length > 0 && pins.size === 0) throw new ApiError('unreadable', status);
	return { items: [...pins.values()], next: nextCursor(body, false) };
}
