import { sentences, t } from '../i18n/index.svelte.ts';
import type { Pin } from '../api/types.ts';
import { cleanLink, originalGuess, videoFiles } from '../api/urls.ts';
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
	return !r.ok && r.reason === 'full' ? sentences(t('fail.notSaved'), t('fail.storageFull')) : t('fail.notSavedRetry');
}

/** For an error from a native plugin. With `config` it can name what does not answer. */
export function nativeText(e: unknown, config: RouteConfig | null = null): string {
	const reason = nativeReason(e, config);
	return ['STORAGE_FULL', 'PERMISSION_DENIED'].includes(codeOf(e) ?? '') ? sentences(t('fail.notSaved'), reason) : reason;
}

/** Only why it failed, for where the rest was said already. */
export function nativeReason(e: unknown, config: RouteConfig | null = null): string {
	switch (codeOf(e)) {
		case 'BLOCKED':
			return describe('route-blocked').title;
		case 'ROUTE_DOWN':
			return describe('route-down', config).title;
		case 'OFFLINE':
			return t('fail.offline');
		case 'NOT_ON_ROUTE':
			return describe('not-on-route').title;
		case 'TIMEOUT':
			return t('fail.tookLong');
		case 'TOO_LARGE':
			return t('fail.fileTooLarge');
		case 'STORAGE_FULL':
			return t('fail.storageFull');
		case 'PERMISSION_DENIED':
			return t('fail.notAllowed');
		case 'NO_APP':
			return t('fail.noApp');
		case 'NOT_SUPPORTED':
			return t('fail.phoneCannot');
		default:
			return t('fail.other');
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

/** `quiet` where a button next to it shows that the picture is saved. */
export async function savePin(pin: Pin, quiet = false): Promise<boolean> {
	const r = await library.save(pin);
	if (!r.ok) {
		toast(notSaved(r));
		return false;
	}
	haptic();
	if (!quiet) toast(t('pin.saved'), { label: t('pin.addTo'), run: () => chooseCollection(pin), offer: true });
	// Nothing on the screen shows this, so it is said once, when it is of use for the first time.
	else if (library.pins.length === 1) toast(t('pin.holdTip'));
	return true;
}

export async function removePin(pin: Pin): Promise<boolean> {
	const { result, undo } = await library.remove(pin.id);
	if (!result.ok) {
		toast(t('fail.notRemoved'));
		return false;
	}
	toast(t('pin.removed'), {
		label: t('all.undo'),
		run: async () => {
			const back = await undo();
			if (!back.ok) toast(notSaved(back));
		}
	});
	return true;
}

/** Puts one pin into the gallery. `still` means that a video had no file, so its picture was saved. */
export async function toGallery(pin: Pin): Promise<'picture' | 'video' | 'still'> {
	const files = videoFiles(pin.video);
	if (files.length > 0) {
		try {
			await Device.saveMedia({ urls: files, type: 'video' });
			return 'video';
		} catch (e) {
			// Not there, or something else. Other failures would hit the picture too, or are worth a new try.
			if (codeOf(e) !== 'BAD_CONTENT') throw e;
		}
	}
	await Device.saveMedia({ urls: pictureUrls(pin), type: 'image' });
	return pin.video ? 'still' : 'picture';
}

const SAVED_AS = { picture: 'pin.downloaded', video: 'pin.downloadedVideo', still: 'pin.downloadedStill' } as const;

/** What the download button gets. */
export const downloadLabel = (pin: Pin) => t(videoFiles(pin.video).length > 0 ? 'pin.downloadVideo' : 'pin.downloadPicture');

export async function downloadPin(pin: Pin): Promise<boolean> {
	toast(t('pin.downloading'));
	try {
		toast(t(SAVED_AS[await toGallery(pin)]));
		return true;
	} catch (e) {
		await tell(e);
		return false;
	}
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

/** The address to hand on: only numeric pins can be opened by others. */
export function shareLink(pin: Pin): string | null {
	if (/^\d{1,25}$/.test(pin.id)) return `https://www.pinterest.com/pin/${pin.id}/`;
	return pin.link ? cleanLink(pin.link) : null;
}

/** The picture, with its title and the link for apps that take text along. */
export function sharePin(pin: Pin): Promise<boolean> {
	const link = shareLink(pin);
	const text = link ? [pin.title.trim(), link].filter(Boolean).join('\n') : undefined;
	return attempt(async () => {
		try {
			await Device.shareImage({ urls: pictureUrls(pin), text });
		} catch (e) {
			if (!link || ['CANCELLED', 'NO_APP'].includes(codeOf(e) ?? '')) throw e;
			await Device.shareText({ text: link });
		}
	});
}
export const copyPicture = (pin: Pin) => attempt(() => Device.copyImage({ urls: pictureUrls(pin) }), t('pin.copied'));

export async function hidePin(pin: Pin, quiet = false): Promise<boolean> {
	const r = await hidden.hidePin(pin);
	if (!r.ok) toast(t('fail.notHidden'));
	else if (!quiet) toast(t('pin.hidden'), { label: t('all.undo'), run: () => hidden.unhide('pin', pin.id) });
	return r.ok;
}

export async function hidePerson(pin: Pin, quiet = false): Promise<boolean> {
	const person = pin.author;
	if (!person) return false;
	const r = await hidden.hidePerson(person);
	if (!r.ok) toast(t('fail.notHidden'));
	else if (!quiet) {
		toast(t('pin.personHidden', { name: person.name || person.username }), {
			label: t('all.undo'),
			run: () => hidden.unhide('person', person.username)
		});
	}
	return r.ok;
}

/** Opens an address that was already checked with safeLink. Screens show LinkSheet first unless the user turned that off. */
export const openAddress = (url: string) =>
	attempt(async () => {
		const { opened } = await Device.openExternal({ url });
		if (!opened) toast(t('link.noApp'));
	});
