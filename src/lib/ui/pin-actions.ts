import { sentences, t } from '../i18n/index.svelte.ts';
import { isNumericId } from '../api/ids.ts';
import type { PersonRef, Pin } from '../api/types.ts';
import { originalGuess, videoFiles } from '../api/urls.ts';
import { hidden } from '../data/hidden.svelte.ts';
import { library } from '../data/library.svelte.ts';
import type { Collection, SaveResult } from '../data/model.ts';
import { codeOf, Device, Router, type RouteConfig, type SavedMedia } from '../native/index.ts';
import { onlyPicture, picturesOf } from '../pin/merge.ts';
import { describe } from './failure.ts';
import { haptic } from './haptic.ts';
import { chooseCollection } from './picker.svelte.ts';
import { pinTitle } from './pin-info.ts';
import { toast, working, type ToastAction } from './toast.svelte.ts';
import { offerUndo } from './undo.ts';
import { SvelteMap } from 'svelte/reactivity';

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
		case 'TOO_MANY':
		case 'SERVER_ERROR':
			return describe('refused', config).title;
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

/** The text for these says who did not answer. */
const NAMED = new Set(['ROUTE_DOWN', 'TOO_MANY', 'SERVER_ERROR']);

async function tell(e: unknown) {
	const state = NAMED.has(codeOf(e) ?? '') ? await Router.getRoute().catch(() => null) : null;
	toast(nativeText(e, state?.config));
}

/** Largest first. The next one is used when one fails. */
export function pictureUrls(pin: Pin): string[] {
	const { image, gif } = pin;
	const all = [gif?.url, image.original?.url, originalGuess(image), ...image.sizes.map((s) => s.url).reverse()];
	return [...new Set(all.filter((u): u is string => !!u))];
}

/** Offers to go on with a collection, unless `offer` is off because a button beside it does. */
export async function savePin(pin: Pin, offer = true): Promise<boolean> {
	const r = await library.save(pin);
	if (!r.ok) {
		toast(notSaved(r));
		return false;
	}
	haptic();
	const action = offer ? { label: t('pin.addTo'), run: () => chooseCollection(pin), offer } : undefined;
	// Nothing on the page of a picture shows this, so it is said once, when it is of use for the first time.
	toast(t('pin.savedToLibrary'), action, { fresh: true, sub: !offer && library.pins.length === 1 ? t('pin.holdTip') : undefined });
	return true;
}

/** Where a saved picture is, as a whole text. */
export function savedWhere(pin: Pin): string {
	const [first, ...more] = library.inCollections(pin.id);
	if (!first) return t('library.savedNowhere');
	return more.length === 0 ? t('library.savedIn', { name: first.name }) : t('library.savedInMany', { count: more.length + 1 });
}

/** What the button of a saved picture is called for a screen reader. It opens the collections. */
export const savedLabel = (pin: Pin): string =>
	library.inCollections(pin.id).length === 0 ? t('pin.savedAdd') : t('pin.changeSaved', { where: savedWhere(pin) });

/** Takes pictures out of the library and out of every collection. */
export async function unsave(pins: Pin[]): Promise<boolean> {
	const gone = pins.map((pin) => ({ pin, from: [] as Collection[] }));
	// Not inCollections() for each: with thousands of pictures that takes seconds.
	const byId = new Map(gone.map((g) => [g.pin.id, g.from]));
	for (const c of library.collections) for (const id of c.pinIds) byId.get(id)?.push(c);
	const { result, undo } = await library.remove(pins.map((p) => p.id));
	if (!result.ok) {
		toast(t(result.reason === 'full' ? 'fail.notChangedFull' : 'fail.notChanged'));
		return false;
	}
	const say = (all: typeof gone) => {
		const count = all.length;
		const names = new Map(all.flatMap((g) => g.from.map((c) => [c.id, c.name])));
		const [name] = names.values();
		return {
			pins: all.map((g) => g.pin),
			text: names.size === 0 ? t('pin.unsaved', { count }) : names.size === 1 ? t('pin.unsavedFrom', { count, name }) : t('pin.unsavedFromMany', { count })
		};
	};
	offerUndo('unsave', gone, (g) => g.pin.id, undo, { say, still: (g) => !library.isSaved(g.pin.id) });
	return true;
}

/** When something was last tried with a pin. */
const tries = new SvelteMap<string, number>();
let count = 0;
type Try = 'download' | 'download-all' | 'share' | 'copy';
const trying = (what: Try, pin: Pin) => tries.set(`${what} ${pin.id}`, ++count);

/** For a message that something failed: true until it was tried again with each of these, from wherever. */
export function untried(what: Try, pins: Pin[]): () => boolean {
	const failedAt = count;
	return () => pins.some((pin) => (tries.get(`${what} ${pin.id}`) ?? 0) <= failedAt);
}

/** What is on the phone now. `still` means that a video had no file, so its picture was saved. */
export interface Downloaded extends Pick<SavedMedia, 'folder' | 'uri'> { still: boolean }

/** Puts one pin on the phone, where its gallery finds it. */
export async function toPhone(pin: Pin): Promise<Downloaded> {
	trying('download', pin);
	const files = videoFiles(pin.video);
	if (files.length > 0) {
		try {
			return { ...(await Device.saveMedia({ urls: files, type: 'video' })), still: false };
		} catch (e) {
			// Not there, or something else. Other failures would hit the picture too, or are worth a new try.
			if (codeOf(e) !== 'BAD_CONTENT') throw e;
		}
	}
	return { ...(await Device.saveMedia({ urls: pictureUrls(pin), type: 'image' })), still: !!pin.video };
}

/** The folders by their names on the phone. Not every phone has a gallery, and each calls its albums something else. */
export function inFolder(files: Downloaded[]): string {
	const [first, second] = new Set(files.map((f) => f.folder));
	return second ? t('pin.inFolders', { first, second }) : t('pin.inFolder', { folder: first });
}

const opening = (label: string, file: Downloaded, uri: string): ToastAction => ({ label, run: () => openDownloaded(file, uri), offer: true });

async function openDownloaded(file: Downloaded, uri: string): Promise<void> {
	try {
		await Device.openMedia({ uri });
	} catch (e) {
		if (codeOf(e) === 'GONE') toast(t('pin.fileGone'));
		else toast(nativeReason(e), NO_USE.has(codeOf(e) ?? '') ? undefined : opening(t('all.open'), file, uri), { sub: inFolder([file]) });
	}
}

/** Says what was downloaded and where it is, and offers to open it. Of several it is the last one: Android can't open a folder. */
export function sayDownloaded(text: string, files: Downloaded[], fresh = true): void {
	const last = files[files.length - 1];
	const { uri } = last;
	const label = t(files.length > 1 ? 'pin.openLast' : 'all.open');
	toast(text, uri ? opening(label, last, uri) : undefined, { sub: inFolder(files), fresh });
}

/** For one that is on the phone. */
export const downloadedOne = (file: Downloaded) => t(file.still ? 'pin.onlyStill' : 'pin.downloadDone');

/** What the download button gets. */
export const downloadLabel = (pin: Pin) => t(videoFiles(pin.video).length > 0 ? 'pin.downloadVideo' : 'pin.downloadPicture');

/** Another try would end the same way. */
const NO_USE = new Set(['NO_APP', 'NOT_SUPPORTED', 'NOT_ON_ROUTE', 'TOO_LARGE']);

/** Says what did not work with which picture, and why. */
async function failed(what: string, pin: Pin, e: unknown, kind: Try, again: () => unknown) {
	const still = untried(kind, [pin]);
	const code = codeOf(e);
	const state = NAMED.has(code ?? '') ? await Router.getRoute().catch(() => null) : null;
	const reason = code === 'TIMEOUT' ? t('fail.slow') : nativeReason(e, state?.config);
	const retry = NO_USE.has(code ?? '') ? undefined : { label: t('all.tryAgain'), run: again, retry: true };
	// The button says "Try again" already.
	toast(retry && reason === t('fail.other') ? what : sentences(what, reason), retry, { sub: pinTitle(pin), pins: [pin], still });
}

/** What is being fetched for one picture right now. */
const running = new Map<string, Promise<boolean>>();

/** A second tap while it still runs gets the same run, not another one. */
function once(what: Try, pin: Pin, run: (pin: Pin) => Promise<boolean>): Promise<boolean> {
	// Pictures of one pin differ in the name of their file, which is the same for every size.
	const file = what === 'download-all' ? '' : pictureUrls(pin).at(-1)?.replace(/^.*\/|\.\w+$/g, '');
	const key = `${what} ${pin.id} ${file}`;
	const now = running.get(key) ?? run(pin).finally(() => running.delete(key));
	running.set(key, now);
	return now;
}

export const downloadPin = (pin: Pin): Promise<boolean> => once('download', pin, download);

async function download(pin: Pin): Promise<boolean> {
	const over = working(t('pin.downloading'));
	try {
		const file = await toPhone(pin);
		over();
		sayDownloaded(downloadedOne(file), [file]);
		return true;
	} catch (e) {
		over();
		await failed(t('pin.notDownloaded'), pin, e, 'download', () => downloadPin(pin));
		return false;
	}
}

/** Every picture of a pin that has several. `files` are those that are there already, from the first one on. */
export const downloadEach = (pin: Pin, files: Downloaded[] = []): Promise<boolean> => once('download-all', pin, () => each(pin, files));

async function each(pin: Pin, files: Downloaded[]): Promise<boolean> {
	trying('download-all', pin);
	const total = picturesOf(pin).length;
	for (let i = files.length; i < total; i++) {
		const over = working(t('pin.downloadingOf', { number: i + 1, total }));
		try {
			const file = await Device.saveMedia({ urls: pictureUrls(onlyPicture(pin, i)), type: 'image' });
			over();
			files = [...files, { ...file, still: false }];
		} catch (e) {
			over();
			const what = i > 0 ? t('pin.downloadedSome', { done: i, total }) : t('pin.notDownloaded');
			await failed(what, onlyPicture(pin, i), e, 'download-all', () => downloadEach(pin, files));
			return false;
		}
	}
	sayDownloaded(t('pin.downloadDoneAll', { count: total }), files);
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

/** The address on Pinterest: only numeric pins can be opened by others. */
export const pinterestLink = (pin: Pin): string | null => (isNumericId(pin.id) ? `https://www.pinterest.com/pin/${pin.id}/` : null);

/** Most pictures are there sooner, and then only the share menu shows. */
const SOON_MS = 500;

/** Says that a picture is loading, once that takes a while. Call the result when it is over. */
function sayIfSlow(): () => void {
	let over = () => {};
	const slow = setTimeout(() => (over = working(t('pin.downloading'))), SOON_MS);
	return () => {
		clearTimeout(slow);
		over();
	};
}

/** The picture, with its title and the link to Pinterest for apps that take text along. */
export const sharePin = (pin: Pin): Promise<boolean> => once('share', pin, share);

async function share(pin: Pin): Promise<boolean> {
	trying('share', pin);
	const arrived = sayIfSlow();
	const link = pinterestLink(pin);
	const text = link ? [pin.title.trim(), link].filter(Boolean).join('\n') : undefined;
	try {
		await Device.shareImage({ urls: pictureUrls(pin), text }).catch((e) => {
			if (!link || ['CANCELLED', 'NO_APP'].includes(codeOf(e) ?? '')) throw e;
			return Device.shareText({ text: link });
		});
		arrived();
		return true;
	} catch (e) {
		arrived();
		if (codeOf(e) !== 'CANCELLED') await failed(t('pin.notShared'), pin, e, 'share', () => sharePin(pin));
		return false;
	}
}

export const copyPicture = (pin: Pin): Promise<boolean> =>
	once('copy', pin, () => {
		const arrived = sayIfSlow();
		return attempt(() => Device.copyImage({ urls: pictureUrls(pin) }).finally(arrived), t('pin.copied'));
	});

export async function copyLink(text: string): Promise<void> {
	try {
		await Device.copyText({ text });
		toast(t('link.copied'));
	} catch {
		toast(t('link.copyFailed'));
	}
}

/** Where to find it again. `stays` when the picture is still there, in the library. */
const hiddenNote = (stays: boolean) => t(stays ? 'pin.savedStay' : 'pin.hiddenList');

export async function hidePin(pin: Pin, stays = false): Promise<boolean> {
	const r = await hidden.hidePin(pin);
	if (!r.ok) toast(t('fail.notHidden'));
	else {
		offerUndo('hide', [pin], (p) => p.id, () => hidden.unhide('pin', pin.id), {
			say: (all) => ({ text: t('pin.hidden', { count: all.length }), sub: hiddenNote(stays) }),
			still: (p) => hidden.pins.some((h) => h.id === p.id)
		});
	}
	return r.ok;
}

export async function hidePerson(person: PersonRef, stays = false): Promise<boolean> {
	const r = await hidden.hidePerson(person);
	if (!r.ok) toast(t('fail.notHidden'));
	else {
		offerUndo('hide-person', [person], (p) => p.username, () => hidden.unhide('person', person.username), {
			say: (all) => ({
				text: all.length === 1 ? t('pin.personHidden', { name: all[0].name || all[0].username }) : t('pin.peopleHidden', { count: all.length }),
				sub: hiddenNote(stays)
			}),
			still: (p) => hidden.people.some((h) => h.username.toLowerCase() === p.username.toLowerCase())
		});
	}
	return r.ok;
}

/** Shows it in lists again. */
export async function unhide(kind: 'pin' | 'person', key: string): Promise<void> {
	const r = await hidden.unhide(kind, key);
	if (!r.ok) toast(t('fail.notChanged'));
}

/** Opens an address that was already checked with safeLink. Screens show LinkSheet first unless the user turned that off. */
export const openAddress = (url: string) =>
	attempt(async () => {
		const { opened } = await Device.openExternal({ url });
		if (!opened) toast(t('link.noApp'));
	});
