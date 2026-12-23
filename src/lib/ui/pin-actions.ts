import type { Pin } from '../api/types.ts';
import { cleanLink, originalGuess } from '../api/urls.ts';
import { hidden } from '../data/hidden.svelte.ts';
import { library } from '../data/library.svelte.ts';
import type { SaveResult } from '../data/model.ts';
import { codeOf, Device, Router, type RouteConfig } from '../native/index.ts';
import { describe } from './failure.ts';
import { haptic } from './haptic.ts';
import { chooseCollection } from './picker.svelte.ts';
import { toast } from './toast.svelte.ts';

/** One sentence for a failed save, for toast(). */
export function notSaved(r: SaveResult): string {
	return !r.ok && r.reason === 'full' ? "Not saved. The phone's storage is full." : 'Not saved. The phone could not store it.';
}

/** One sentence for an error from a native plugin. With the route it can name what does not answer. */
export function nativeText(e: unknown, route: RouteConfig | null = null): string {
	switch (codeOf(e)) {
		case 'BLOCKED':
			return 'Choose a connection first. Nothing was sent.';
		case 'ROUTE_DOWN':
			return describe('route-down', route).title;
		case 'OFFLINE':
			return 'No connection.';
		case 'NOT_ON_ROUTE':
			return 'This connection cannot do that.';
		case 'TIMEOUT':
			return 'The answer took too long.';
		case 'TOO_LARGE':
			return 'The file is too large.';
		case 'STORAGE_FULL':
			return "Not saved. The phone's storage is full.";
		case 'PERMISSION_DENIED':
			return 'Not saved. Pinfold is not allowed to write to the gallery.';
		case 'NO_APP':
			return 'No app on this phone can do that.';
		case 'NOT_SUPPORTED':
			return 'This phone cannot do that.';
		default:
			return 'That did not work. Try again.';
	}
}

async function tell(e: unknown) {
	const state = codeOf(e) === 'ROUTE_DOWN' ? await Router.getRoute().catch(() => null) : null;
	toast(nativeText(e, state?.config));
}

/** Largest first. The next one is used when one fails. */
export function pictureUrls(pin: Pin): string[] {
	const { image, gif } = pin;
	const all = [gif?.url, image.original?.url, originalGuess(image), ...image.sizes.map((s) => s.url).reverse()];
	return [...new Set(all.filter((u): u is string => !!u))];
}

export async function savePin(pin: Pin): Promise<boolean> {
	const r = await library.save(pin);
	if (!r.ok) {
		toast(notSaved(r));
		return false;
	}
	haptic();
	toast('Saved', { label: 'Choose collection', run: () => chooseCollection(pin) });
	return true;
}

export async function removePin(pin: Pin): Promise<boolean> {
	const { result, undo } = await library.remove(pin.id);
	if (!result.ok) {
		toast('Not removed. The phone could not store the change.');
		return false;
	}
	toast('Removed from Library', {
		label: 'Undo',
		run: async () => {
			const back = await undo();
			if (!back.ok) toast(notSaved(back));
		}
	});
	return true;
}

export async function downloadPin(pin: Pin): Promise<boolean> {
	const video = pin.video?.type === 'mp4' ? pin.video.url : null;
	toast('Downloading');
	try {
		await Device.saveMedia(video ? { urls: [video], type: 'video' } : { urls: pictureUrls(pin), type: 'image' });
	} catch (e) {
		await tell(e);
		return false;
	}
	if (video) toast('Video saved to Movies, in Pinfold');
	else if (pin.video) toast('Saved the picture. This video cannot be downloaded.');
	else toast('Saved to Pictures, in Pinfold');
	return true;
}

async function attempt(run: () => Promise<unknown>, done?: string): Promise<boolean> {
	try {
		await run();
		if (done) toast(done);
		return true;
	} catch (e) {
		if (codeOf(e) !== 'CANCELLED') await tell(e);
		return false;
	}
}

/** The address to hand on: only numeric pins can be opened by others. Null means: share the picture. */
export function shareLink(pin: Pin): string | null {
	if (/^\d{1,25}$/.test(pin.id)) return `https://www.pinterest.com/pin/${pin.id}/`;
	return pin.link ? cleanLink(pin.link) : null;
}

export function sharePin(pin: Pin): Promise<boolean> {
	const text = shareLink(pin);
	return text ? attempt(() => Device.shareText({ text })) : sharePicture(pin);
}

export const sharePicture = (pin: Pin) => attempt(() => Device.shareImage({ urls: pictureUrls(pin) }));
export const copyPicture = (pin: Pin) => attempt(() => Device.copyImage({ urls: pictureUrls(pin) }), 'Picture copied');

export async function hidePin(pin: Pin, quiet = false): Promise<boolean> {
	const r = await hidden.hidePin(pin);
	if (!r.ok) toast('Not hidden. The phone could not store it.');
	else if (!quiet) toast('Picture hidden', { label: 'Undo', run: () => hidden.unhide('pin', pin.id) });
	return r.ok;
}

export async function hidePerson(pin: Pin, quiet = false): Promise<boolean> {
	const person = pin.author;
	if (!person) return false;
	const r = await hidden.hidePerson(person);
	if (!r.ok) toast('Not hidden. The phone could not store it.');
	else if (!quiet) {
		toast(`${person.name || person.username} is hidden`, {
			label: 'Undo',
			run: () => hidden.unhide('person', person.username)
		});
	}
	return r.ok;
}

/** Opens an address that was already checked with safeLink. Screens show LinkSheet first unless the user turned that off. */
export const openAddress = (url: string) =>
	attempt(async () => {
		const { opened } = await Device.openExternal({ url });
		if (!opened) toast('No app on this phone can open it.');
	});
