import type { Pin } from '../api/types.ts';
import { mediaUrl, pickImage } from '../api/urls.ts';
import { library } from '../data/library.svelte.ts';
import { settings } from '../data/settings.svelte.ts';
import { Router } from '../native/index.ts';

/** Saved pictures whose copy was asked for already. */
const passed = new Set<string>();
let first = true;

const fileOf = (pin: Pin) => pickImage(pin.image, innerWidth, devicePixelRatio || 1, 'detail', settings.current.lessData).url;

/** Call it when the library is there and after each change. */
export function keepPictures(): void {
	const fresh = library.pins.filter(({ pin }) => !passed.has(pin.id));
	if (fresh.length === 0 && !first) return;
	for (const { pin } of fresh) passed.add(pin.id);
	const urls = fresh.map(({ pin }) => fileOf(pin)).filter((url) => mediaUrl(url) !== '');
	// Only at the start are others deleted, so that Undo finds its picture again.
	const all = first;
	first = false;
	void Router.keep({ urls, all }).catch(() => {});
}

/** The way out may be open again, so what could not be fetched is asked for once more. */
export function keepAgain(): void {
	passed.clear();
	keepPictures();
}
