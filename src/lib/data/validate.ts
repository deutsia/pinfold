// The one check for data that comes from outside the app. Everything is rebuilt from known keys.
import type { BoardRef, ImageRef, ImageSet, PersonRef, Pin, PinId, VideoRef } from '../api/types.ts';
import { canonicalImageUrl, safeColor, safeLink } from '../api/urls.ts';

export const PIN_ID = /^(?:\d{1,25}|e1_[A-Za-z0-9_-]{10,200}|img_[0-9a-f]{32}|old_[0-9a-f]{16})$/;
export const NAME_LIMIT = 100;
export const TEXT_LIMIT = 5000;
const SLIDE_LIMIT = 50;

/** Stands for a picture whose address is lost. mediaUrl('') is '', so nothing is requested. */
export const MISSING_PICTURE: ImageSet = { sizes: [{ url: '', w: 0, h: 0 }], original: null };

export type Raw = Record<string, unknown>;
export const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
export const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Keeps the first of each key, in place. */
export function uniqueBy<T>(list: T[], key: (t: T) => string): T[] {
	const seen = new Set<string>();
	return list.filter((t) => !seen.has(key(t)) && seen.add(key(t)));
}

/** Cut to a length without leaving half of a character behind. */
export const textOf = (v: unknown, limit: number): string =>
	typeof v === 'string' ? v.slice(0, limit).toWellFormed() : '';
export const nameOf = (v: unknown) => textOf(v, NAME_LIMIT * 4).trim().slice(0, NAME_LIMIT).toWellFormed();
export const numberOf = (v: unknown, max: number, otherwise = 0): number =>
	typeof v === 'number' && v >= 0 && v <= max ? v : otherwise;
export const pinIdOf = (v: unknown): PinId | null => (typeof v === 'string' && PIN_ID.test(v) ? v : null);

/** A user name or board address part. It ends up in a path, so nothing that could leave it. */
export function partOf(v: unknown): string | null {
	return typeof v === 'string' && /^[^\s/\\?#\p{C}]{1,200}$/u.test(v) && !/^\.+$/.test(v) ? v : null;
}

export function imageOf(v: unknown): ImageRef | null {
	const url = isObject(v) && typeof v.url === 'string' ? v.url : '';
	if (url === '' || canonicalImageUrl(url) !== url) return null;
	return { url, w: numberOf((v as Raw).w, 50_000), h: numberOf((v as Raw).h, 50_000) };
}

function imageSetOf(v: unknown): ImageSet | null {
	if (!isObject(v)) return null;
	const sizes = listOf(v.sizes).slice(0, 20).map(imageOf).filter((s) => s !== null);
	const original = imageOf(v.original);
	if (sizes.length > 0) return { sizes: sizes.sort((a, b) => a.w - b.w), original };
	return original ? { sizes: [original], original: null } : null;
}

function isMissingPicture(v: unknown): boolean {
	const sizes = isObject(v) ? listOf(v.sizes) : [];
	return sizes.length === 1 && isObject(sizes[0]) && sizes[0].url === '';
}

function videoOf(v: unknown): VideoRef | null {
	if (!isObject(v) || (v.type !== 'mp4' && v.type !== 'hls')) return null;
	if (typeof v.url !== 'string' || !/^https:\/\/v1\.pinimg\.com\/[A-Za-z0-9._~%/-]{1,500}$/.test(v.url)) return null;
	if (/\/\.\.?(?:\/|$)|%2e/i.test(v.url)) return null;
	return {
		url: v.url,
		type: v.type,
		durationMs: numberOf(v.durationMs, 86_400_000),
		w: numberOf(v.w, 50_000),
		h: numberOf(v.h, 50_000)
	};
}

export function personOf(v: unknown): PersonRef | null {
	const username = isObject(v) ? partOf(v.username) : null;
	if (!username) return null;
	const { name, avatar } = v as Raw;
	return { username, name: nameOf(name) || username, avatar: typeof avatar === 'string' ? canonicalImageUrl(avatar) : null };
}

export function boardOf(v: unknown): BoardRef | null {
	const username = isObject(v) ? partOf(v.username) : null;
	const slug = isObject(v) ? partOf(v.slug) : null;
	if (!username || !slug) return null;
	const { id, name } = v as Raw;
	return { id: typeof id === 'string' && /^\d{1,25}$/.test(id) ? id : null, name: nameOf(name) || slug, username, slug };
}

/** Null when it is not a usable pin. */
export function pinOf(v: unknown): Pin | null {
	const id = isObject(v) ? pinIdOf(v.id) : null;
	if (!isObject(v) || !id) return null;
	const image = imageSetOf(v.image) ?? (isMissingPicture(v.image) ? structuredClone(MISSING_PICTURE) : null);
	if (!image) return null;
	const slides = listOf(v.slides).slice(0, SLIDE_LIMIT).map(imageSetOf).filter((s) => s !== null);
	return {
		id,
		title: textOf(v.title, TEXT_LIMIT),
		description: textOf(v.description, TEXT_LIMIT),
		alt: textOf(v.alt, TEXT_LIMIT),
		image,
		slides: slides.length > 1 ? slides : [],
		gif: imageOf(v.gif),
		video: videoOf(v.video),
		color: safeColor(v.color),
		link: typeof v.link === 'string' && v.link.length <= TEXT_LIMIT ? safeLink(v.link) : null,
		board: boardOf(v.board),
		author: personOf(v.author),
		createdAt: textOf(v.createdAt, 64) || null,
		aiMarked: v.aiMarked === true,
		shopping: v.shopping === true,
		tags: listOf(v.tags).slice(0, 50).map(nameOf).filter((t) => t !== '')
	};
}
