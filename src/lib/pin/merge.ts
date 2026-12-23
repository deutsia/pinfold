import type { ImageRef, ImageSet, Pin } from '../api/types.ts';
import { mediaUrl } from '../api/urls.ts';

/** At least one address the app is allowed to load. */
export const usable = (set: ImageSet) => set.sizes.some((s) => mediaUrl(s.url) !== '');

const fileOf = (r: ImageRef) => r.url.slice(r.url.lastIndexOf('/') + 1).replace(/\.\w+$/, '');

function mergeImages(first: ImageSet, more: ImageSet): ImageSet {
	if (!usable(first)) return more;
	// Another picture under the same id: stay with the one the user tapped.
	if (!more.sizes.some((m) => first.sizes.some((f) => fileOf(m) === fileOf(f)))) return first;
	const byUrl = new Map([...first.sizes, ...more.sizes].filter((s) => s.url).map((s) => [s.url, s]));
	return { sizes: [...byUrl.values()].sort((a, b) => a.w - b.w), original: more.original ?? first.original };
}

/** What the app already had, completed by the answer from Pinterest. Nothing that was there gets lost. */
export function mergePin(first: Pin, more: Pin): Pin {
	const image = mergeImages(first.image, more.image);
	const slides = more.slides.length > 1 ? more.slides : first.slides;
	const worse = first.video?.type === 'mp4' && more.video?.type !== 'mp4';
	return {
		id: first.id,
		title: more.title || first.title,
		description: more.description || first.description,
		alt: more.alt || first.alt,
		image,
		slides: slides.length > 1 ? [image, ...slides.slice(1)] : [],
		gif: more.gif ?? first.gif,
		video: worse ? first.video : (more.video ?? first.video),
		color: usable(first.image) ? first.color : more.color,
		link: more.link ?? first.link,
		board: more.board ?? first.board,
		author: more.author ?? first.author,
		createdAt: more.createdAt ?? first.createdAt,
		aiMarked: first.aiMarked || more.aiMarked,
		shopping: first.shopping || more.shopping,
		tags: more.tags.length > 0 ? more.tags : first.tags
	};
}

/** The pictures of a pin in order, the cover first. Always at least one. */
export const picturesOf = (pin: Pin): ImageSet[] => (pin.slides.length > 1 ? pin.slides : [pin.image]);

/** The pin with only one of its pictures, for downloading, copying and sharing what is on the screen. */
export function onlyPicture(pin: Pin, index: number): Pin {
	const image = picturesOf(pin)[index];
	return pin.slides.length > 1 && image ? { ...pin, image, slides: [], gif: null, video: null } : pin;
}

/** Without moving files, for people who do not want movement before they ask for it. */
export function stills(set: ImageSet): ImageSet {
	const moves = (r: ImageRef | null) => !!r && /\.gif$/i.test(r.url);
	return { sizes: set.sizes.filter((s) => !moves(s)), original: moves(set.original) ? null : set.original };
}
