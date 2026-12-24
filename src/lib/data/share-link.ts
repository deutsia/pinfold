// A collection inside a link. The part after # never reaches the website: browsers keep it to themselves.
import type { Pin, PinId } from '../api/types.ts';
import { pinOf } from './validate.ts';

/** With www: the website redirects there, and Android does not follow that when it checks who may open a link. */
export const SHARE_PAGE = 'https://www.deutsia.com/pinfold/';
/** Longer links are cut off by some messengers. */
export const MAX_LINK = 4000;
const MAX_ITEMS = 500;
const VERSION = 1;
const ENDINGS = ['jpg', 'png', 'gif', 'webp'];
const PICTURE = /^https:\/\/i\.pinimg\.com\/[^/]+\/([0-9a-f]{2})\/([0-9a-f]{2})\/([0-9a-f]{2})\/(\1\2\3[0-9a-f]{26})\.(jpg|png|gif|webp)$/;

export interface LinkShare {
	name: string;
	ids: PinId[];
	/** Pins Pinterest does not answer for. The link carries their picture instead. */
	pictures: Pin[];
}

/** 0 and the number of the pin, or the ending (1 to 4), the height (64 = as high as wide) and the name of the picture. */
function itemOf(pin: Pin): number[] | null {
	if (/^\d{1,19}$/.test(pin.id)) {
		const id = BigInt(pin.id);
		if (id < 1n << 64n && String(id) === pin.id) return [0, ...Array.from({ length: 8 }, (_, i) => Number((id >> BigInt(56 - 8 * i)) & 255n))];
	}
	const size = pin.image.sizes.find((s) => PICTURE.test(s.url)) ?? pin.image.original;
	const found = size && PICTURE.exec(size.url);
	if (!size || !found) return null;
	const height = size.w > 0 && size.h > 0 ? Math.min(255, Math.max(1, Math.round((size.h / size.w) * 64))) : 64;
	return [ENDINGS.indexOf(found[5]) + 1, height, ...found[4].match(/../g)!.map((h) => parseInt(h, 16))];
}

/** Null when the collection does not fit into a link. `left` is the number of pins that no link can carry. */
export function shareLink(name: string, pins: Pin[]): { url: string; left: number } | null {
	const items = pins.map(itemOf).filter((i) => i !== null);
	if (items.length === 0 || items.length > MAX_ITEMS) return null;
	let words = [...name];
	let title = new TextEncoder().encode(name);
	while (title.length > 255) title = new TextEncoder().encode((words = words.slice(0, -1)).join(''));
	const bytes = [VERSION, title.length, ...title, ...items.flat()];
	const url = `${SHARE_PAGE}#${btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
	return url.length > MAX_LINK ? null : { url, left: pins.length - items.length };
}

const LINK = /(?:https:\/\/(?:www\.)?deutsia\.com\/pinfold\/?#|pinfold:\/\/c\/)([A-Za-z0-9_-]{4,40000})(?![A-Za-z0-9_-])/i;

/** Finds such a link in a text. Null when there is none, or when it is damaged. */
export function readShareLink(text: string): LinkShare | null {
	const packed = LINK.exec(text)?.[1];
	if (!packed) return null;
	try {
		const bytes = Uint8Array.from(atob(packed.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
		if (bytes[0] !== VERSION) return null;
		let at = 2 + bytes[1];
		if (at >= bytes.length) return null;
		const share: LinkShare = { name: new TextDecoder().decode(bytes.subarray(2, at)), ids: [], pictures: [] };
		while (at < bytes.length) {
			const kind = bytes[at++];
			const length = kind === 0 ? 8 : 17;
			// A link that was cut off on its way.
			if (kind > ENDINGS.length || at + length > bytes.length || share.ids.length >= MAX_ITEMS) return null;
			const part = bytes.subarray(at, (at += length));
			if (kind === 0) {
				share.ids.push(String(part.reduce((n, b) => (n << 8n) | BigInt(b), 0n)));
				continue;
			}
			const hash = Array.from(part.subarray(1), (b) => b.toString(16).padStart(2, '0')).join('');
			const path = `${hash.slice(0, 2)}/${hash.slice(2, 4)}/${hash.slice(4, 6)}/${hash}.${ENDINGS[kind - 1]}`;
			const size = (w: number) => ({ url: `https://i.pinimg.com/${w}x/${path}`, w, h: Math.max(1, Math.round((w * part[0]) / 64)) });
			const pin = pinOf({ id: `img_${hash}`, image: { sizes: [size(236), size(474), size(736)] } });
			if (!pin) return null;
			share.ids.push(pin.id);
			share.pictures.push(pin);
		}
		return { ...share, ids: [...new Set(share.ids)] };
	} catch {
		return null;
	}
}
