// Turns what versions up to 0.1.x and the unreleased builds after it stored into the present shapes.
import type { ImageRef, ImageSet, PersonRef, Pin, PinId } from '../api/types.ts';
import { canonicalImageUrl, safeColor, safeLink } from '../api/urls.ts';
import { followBoard, followPerson, followTopic } from './follows.svelte.ts';
import type { Follow } from './model.ts';
import { isObject, listOf, MISSING_PICTURE, partOf, uniqueBy, type Raw } from './validate.ts';

const text = (v: unknown) => (typeof v === 'string' ? v : '');
const imageUrl = (v: unknown) => (typeof v === 'string' && v !== '' ? canonicalImageUrl(v) : null);
const unsized = (url: string): ImageRef => ({ url, w: 0, h: 0 });

/** 16 hex digits (cyrb53's mixing, both halves kept). Only tells old pins apart; not for security. */
export function shortHash(s: string): string {
	let a = 0xdeadbeef;
	let b = 0x41c6ce57;
	for (let i = 0; i < s.length; i++) {
		const c = s.charCodeAt(i);
		a = Math.imul(a ^ c, 2654435761);
		b = Math.imul(b ^ c, 1597334677);
	}
	a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
	b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
	return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
}

function imageSet(raw: unknown): ImageSet | null {
	if (!isObject(raw)) return null;
	const small = [raw['236x'], raw['736x']].map(imageUrl).filter((u) => u !== null);
	const sizes = [...new Set(small)];
	const original = imageUrl(raw.original);
	if (sizes.length > 0) return { sizes: sizes.map(unsized), original: original && !sizes.includes(original) ? unsized(original) : null };
	return original ? { sizes: [unsized(original)], original: null } : null;
}

const largest = (set: ImageSet) => set.original?.url ?? set.sizes[set.sizes.length - 1].url;

function decoded(s: string): string {
	try {
		return decodeURIComponent(s);
	} catch {
		return s;
	}
}

function boardAddress(address: unknown): { username: string; slug: string } | null {
	const parts = text(address).split('/').filter(Boolean).map(decoded);
	const [username, slug] = [partOf(parts[0]), partOf(parts[1])];
	return username && slug && parts.length === 2 ? { username, slug } : null;
}

function person(username: unknown, name: unknown, avatar: unknown): PersonRef | null {
	const known = partOf(text(username).trim());
	return known ? { username: known, name: text(name) || known, avatar: imageUrl(avatar) } : null;
}

const oldId = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');

/** Converts pins, giving the same old pin the same new id every time. */
export class PinConverter {
	/** `old_` ids in use, and the old id each one stands for. */
	#owners = new Map<PinId, string>();

	#id(raw: Raw, image: ImageSet | null): PinId {
		const id = oldId(raw.id);
		if (/^\d{1,25}$/.test(id) || /^e1_[A-Za-z0-9_-]{10,200}$/.test(id)) return id;
		if (/^[0-9a-f]{32}$/i.test(id)) return `img_${id.toLowerCase()}`;
		const url = image && largest(image);
		if (id === '' && url) {
			const file = /\/([0-9a-f]{32})\.[a-z]+$/i.exec(url);
			if (file) return `img_${file[1].toLowerCase()}`;
		}
		const wanted = `old_${shortHash(url ?? `${id}\n${text(raw.title)}\n${text(raw.description)}`)}`;
		const owner = this.#owners.get(wanted);
		if (owner === undefined || owner === id) {
			this.#owners.set(wanted, id);
			return wanted;
		}
		// Another pin already has this picture. Keep both.
		return `old_${shortHash(`${url}\n${id}`)}`;
	}

	/** Null only when `raw` holds no pin at all. */
	pin(raw: unknown): Pin | null {
		if (!isObject(raw) || Object.keys(raw).length === 0) return null;
		const image = imageSet(raw.images);
		const slides = listOf(raw.carouselImages).map(imageSet).filter((s) => s !== null);
		const pinner = isObject(raw.pinner) ? raw.pinner : {};
		const address = boardAddress(raw.boardUrl);
		const full = image && largest(image);
		return {
			id: this.#id(raw, image),
			title: text(raw.title),
			description: text(raw.description),
			alt: '',
			image: image ?? structuredClone(MISSING_PICTURE),
			slides: slides.length > 1 ? slides : [],
			gif: full && /\.gif$/i.test(full) ? unsized(full) : null,
			video: null,
			color: safeColor(raw.dominantColor),
			link: safeLink(raw.link),
			board: address && { id: oldId(raw.boardId) || null, name: text(raw.boardName) || address.slug, ...address },
			author: person(pinner.username, pinner.fullName, pinner.avatarUrl),
			createdAt: text(raw.createdAt) || null,
			aiMarked: false,
			shopping: false,
			tags: []
		};
	}
}

export interface OldFollows { follows: Follow[]; hiddenPeople: PersonRef[]; hiddenPins: Pin[] }

/** Also reads the subscriptions export (`version: 1`), which has the same lists. `known` finds pins by old id. */
export function convertFollows(raw: Raw, known: Map<string, Pin> = new Map()): OldFollows {
	const at = (o: Raw) => (typeof o.addedAt === 'number' && o.addedAt > 0 ? o.addedAt : Date.now());
	const objects = (v: unknown) => listOf(v).filter(isObject);
	const follows: Follow[] = [];
	for (const u of objects(raw.users)) {
		const who = person(u.username, u.fullName, u.avatarUrl);
		if (who) follows.push(followPerson(who, at(u)));
	}
	for (const t of objects(raw.topics)) {
		const name = text(t.query).trim().toWellFormed();
		if (name !== '') follows.push(followTopic({ id: null, name }, at(t)));
	}
	for (const b of objects(raw.boards)) {
		const address = boardAddress(b.slug);
		if (address) follows.push(followBoard({ id: oldId(b.id) || null, name: text(b.name) || address.slug, ...address }, at(b)));
	}
	const converter = new PinConverter();
	return {
		follows: uniqueBy(follows, (f) => f.key),
		hiddenPeople: uniqueBy(
			listOf(raw.hiddenPinners).map((u) => person(u, '', '')).filter((p) => p !== null),
			(p) => p.username.toLowerCase()
		),
		hiddenPins: uniqueBy(
			listOf(raw.hiddenPinIds).filter((id) => oldId(id) !== '').map((id) => known.get(oldId(id)) ?? converter.pin({ id })!),
			(p) => p.id
		)
	};
}
