import { isNumericId, isOpaqueId } from './ids.ts';
import { rec, type Answer } from './request.ts';
import {
	ApiError, type Board, type BoardRef, type BoardSection, type ImageRef, type ImageSet, type Page, type PersonRef,
	type Pin, type Profile, type VideoRef
} from './types.ts';
import { canonicalImageUrl, safeColor, safeLink } from './urls.ts';

const MAX_TEXT = 5000;
const MAX_TAGS = 10;
/**
 * Values of `digital_media_source_type` seen on pictures made with AI. The field may well name ordinary sources too, such
 * as a camera, so a value that is not known does not count.
 */
const AI_SOURCES: readonly unknown[] = [11, 16, 18];

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const number = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);

function firstText(...values: unknown[]): string {
	for (const v of values) {
		const text = typeof v === 'string' ? v.trim() : '';
		if (text !== '') return text.slice(0, MAX_TEXT);
	}
	return '';
}

function image(v: unknown): ImageRef | null {
	const { url, width, height } = rec(v);
	const canonical = typeof url === 'string' ? canonicalImageUrl(url) : null;
	return canonical ? { url: canonical, w: number(width), h: number(height) } : null;
}

/** `images` as Pinterest sends it: "236x", "474x", ..., "orig". Square and banner crops are left out. */
export function parseImages(v: unknown): ImageSet | null {
	const images = rec(v);
	const original = image(images.orig) ?? image(images.originals);
	// Small pictures repeat one width under several names, and "170x" holds the 236x file.
	const byWidth = new Map<number, ImageRef>();
	const names = Object.keys(images).filter((k) => /^\d{2,4}x$/.test(k));
	for (const name of names.sort((a, b) => parseInt(a) - parseInt(b))) {
		const ref = image(images[name]);
		if (ref) byWidth.set(ref.w || parseInt(name), ref);
	}
	const sizes = [...byWidth].sort(([a], [b]) => a - b).map(([, ref]) => ref);
	if (sizes.length === 0 && original) sizes.push(original);
	return sizes.length > 0 ? { sizes, original } : null;
}

const onlyImage = (ref: ImageRef | null): ImageSet | null => ref && { sizes: [ref], original: null };

function videoAddress(v: unknown): { url: string; type: VideoRef['type'] } | null {
	const m = typeof v === 'string' ? /^https:\/\/v1\.pinimg\.com\/[A-Za-z0-9._~/-]+\.(mp4|m3u8)$/.exec(v) : null;
	return m && { url: m[0], type: m[1] === 'mp4' ? 'mp4' : 'hls' };
}

function parseVideo(v: unknown): VideoRef | null {
	const found: VideoRef[] = [];
	for (const [name, entry] of Object.entries(rec(rec(v).video_list))) {
		const { url, width, height, duration } = rec(entry);
		const address = videoAddress(url);
		if (!address) continue;
		const video = { ...address, durationMs: number(duration), w: number(width), h: number(height) };
		if (name === 'V_720P' && video.type === 'mp4') return video;
		found.push(video);
	}
	return found.find((f) => f.type === 'mp4') ?? found[0] ?? null;
}

function videoPoster(v: unknown): ImageRef | null {
	for (const entry of Object.values(rec(rec(v).video_list))) {
		const { thumbnail, width, height } = rec(entry);
		const poster = image({ url: thumbnail, width, height });
		if (poster) return poster;
	}
	return null;
}

function storyCover(v: unknown): ImageSet | null {
	for (const block of list(rec(list(rec(v).pages)[0]).blocks)) {
		const cover = parseImages(rec(rec(block).image).images);
		if (cover) return cover;
	}
	return null;
}

const sameFile = (a: ImageSet, b: ImageSet) => a.sizes.some((x) => b.sizes.some((y) => x.url === y.url));

function parseSlides(v: unknown): ImageSet[] {
	const data = rec(v);
	const slides = list(data.carousel_slots).map((slot) => parseImages(rec(slot).images));
	const cover = slides[number(data.cover_index)];
	const readable = slides.filter((s) => s !== null);
	return cover ? [cover, ...readable.filter((s) => s !== cover)] : readable;
}

function parseGif(embed: unknown, original: ImageRef | null): ImageRef | null {
	const { type, src, width, height } = rec(embed);
	const direct = type === 'gif' ? image({ url: src, width, height }) : null;
	return [direct, original].find((r) => r && /\.gif$/i.test(r.url)) ?? null;
}

export function parsePerson(v: unknown): PersonRef | null {
	const raw = rec(v);
	const username = firstText(raw.username);
	if (username === '') return null;
	let avatar: string | null = null;
	for (const key of ['image_large_url', 'image_medium_url', 'image_small_url']) {
		avatar ??= picture(raw[key]);
	}
	return { username, name: firstText(raw.full_name, username), avatar };
}

/** Pinterest's grey stand-in pictures count as none. */
function picture(v: unknown): string | null {
	const url = typeof v === 'string' ? canonicalImageUrl(v) : null;
	return url?.includes('/images/user/default_') ? null : url;
}

/** "/name/board-slug/" is the only reliable identity of a board; owner and name can both be missing. */
function boardAddress(v: unknown): { username: string; slug: string } | null {
	const m = typeof v === 'string' ? /^(?:https:\/\/[a-z.]+)?\/([^/?#]+)\/([^/?#]+)\/?$/.exec(v) : null;
	if (!m) return null;
	try {
		return { username: decodeURIComponent(m[1]), slug: decodeURIComponent(m[2]) };
	} catch {
		return null;
	}
}

function parseBoardRef(v: unknown): BoardRef | null {
	const raw = rec(v);
	const address = boardAddress(raw.url);
	return address && { id: isNumericId(raw.id) ? raw.id : null, name: firstText(raw.name, address.slug), ...address };
}

function parseTags(v: unknown): string[] {
	const { visual_annotation, annotations_with_links } = rec(v);
	const words = [...list(visual_annotation), ...Object.keys(rec(annotations_with_links))];
	return [...new Set(words.map((w) => firstText(w)).filter(Boolean))].slice(0, MAX_TAGS);
}

function parseDate(v: unknown): string | null {
	const ms = typeof v === 'string' ? Date.parse(v) : NaN;
	return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

export function parsePin(v: unknown): Pin | null {
	const raw = rec(v);
	if (!isNumericId(raw.id) && !isOpaqueId(raw.id)) return null;
	const slides = parseSlides(raw.carousel_data);
	const cover =
		parseImages(raw.images) ?? slides[0] ?? storyCover(raw.story_pin_data) ?? onlyImage(videoPoster(raw.videos));
	if (!cover) return null;
	// Slides come without the original; the pin itself has it for the cover.
	if (slides.length > 0 && sameFile(slides[0], cover)) slides[0] = cover;
	const products = list(rec(raw.rich_summary).products);
	return {
		id: raw.id,
		title: firstText(raw.title, raw.grid_title, raw.closeup_unified_title),
		description: firstText(raw.description, raw.closeup_unified_description, raw.closeup_description),
		alt: firstText(raw.alt_text, raw.auto_alt_text, raw.seo_alt_text),
		image: cover,
		slides: slides.length > 1 ? slides : [],
		gif: parseGif(raw.embed, cover.original),
		video: parseVideo(raw.videos),
		color: safeColor(raw.dominant_color),
		link: safeLink(raw.link),
		board: parseBoardRef(raw.board),
		author: parsePerson(raw.pinner) ?? parsePerson(raw.native_creator),
		createdAt: parseDate(raw.created_at),
		aiMarked: AI_SOURCES.includes(raw.digital_media_source_type),
		shopping: list(raw.shopping_flags).length > 0 || products.length > 0 || raw.is_eligible_for_pdp === true,
		tags: parseTags(raw.pin_join)
	};
}

export function parseBoard(v: unknown): Board | null {
	const raw = rec(v);
	const address = boardAddress(raw.url);
	if (!address || !isNumericId(raw.id)) return null;
	const small = rec(raw.cover_images);
	const cover =
		picture(raw.image_cover_hd_url) ??
		picture(rec(small['400x300']).url) ??
		picture(rec(small['236x']).url) ??
		picture(raw.image_cover_url);
	const more = list(rec(raw.images)['236x']).map((i) => picture(rec(i).url));
	return {
		id: raw.id,
		name: firstText(raw.name, address.slug),
		description: firstText(raw.description),
		...address,
		pinCount: number(raw.pin_count),
		sectionCount: number(raw.section_count),
		covers: [...new Set([cover, ...more].filter((c) => c !== null))].slice(0, 3),
		owner: parsePerson(raw.owner)
	};
}

export function parseSection(v: unknown): BoardSection | null {
	const raw = rec(v);
	if (!isNumericId(raw.id)) return null;
	return { id: raw.id, name: firstText(raw.title, raw.slug), pinCount: number(raw.pin_count) };
}

export function parseProfile(v: unknown): Profile | null {
	const raw = rec(v);
	const person = parsePerson(raw);
	return (
		person && {
			...person,
			avatar: picture(raw.image_xlarge_url) ?? person.avatar,
			bio: firstText(raw.about),
			followers: number(raw.follower_count),
			pinCount: number(raw.pin_count),
			boardCount: number(raw.board_count)
		}
	);
}

function isAdvert(v: unknown): boolean {
	const { is_promoted, promoter, ad_match_reason, campaign_id } = rec(v);
	return [is_promoted, promoter, ad_match_reason, campaign_id].some((x) => Boolean(x) && x !== '0');
}

/**
 * Lists mix the wanted type with stories and adverts, which are skipped. If wanted items are there and none
 * can be read, the format has changed: that is an error, not an empty list.
 */
function items<T>(raw: unknown, type: string, parse: (v: unknown) => T | null, keyOf: (item: T) => string): T[] {
	if (!Array.isArray(raw)) throw new ApiError('unreadable', 200);
	const wanted = raw.filter((v) => (rec(v).type ?? type) === type && !isAdvert(v));
	const found = new Map<string, T>();
	for (const v of wanted) {
		const item = parse(v);
		if (item && !found.has(keyOf(item))) found.set(keyOf(item), item);
	}
	if (wanted.length > 0 && found.size === 0) throw new ApiError('unreadable', 200);
	return [...found.values()];
}

/** Search wraps its list in `results`. */
const listOf = (data: unknown) => (Array.isArray(data) ? data : rec(data).results);

export const readPins = ({ data, next }: Answer): Page<Pin> => ({
	items: items(listOf(data), 'pin', parsePin, (p) => p.id),
	next
});
export const readBoards = ({ data, next }: Answer): Page<Board> => ({
	items: items(listOf(data), 'board', parseBoard, (b) => b.id),
	next
});
export const readPeople = ({ data, next }: Answer): Page<Profile> => ({
	items: items(listOf(data), 'user', parseProfile, (p) => p.username),
	next
});
export const readSections = ({ data, next }: Answer): Page<BoardSection> => ({
	items: items(data, 'board_section', parseSection, (s) => s.id),
	next
});

/** Suggestions also contain people. Only the search words are wanted. */
export const readSuggestions = ({ data }: Answer): string[] =>
	items(rec(data).items, 'query', (v) => firstText(rec(v).query, rec(v).label) || null, (words) => words);

export function readOne<T>(parse: (v: unknown) => T | null): (a: Answer) => T {
	return ({ data }) => {
		const item = parse(data);
		if (!item) throw new ApiError('unreadable', 200);
		return item;
	};
}
