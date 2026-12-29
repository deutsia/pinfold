// What can be done to several pins at once. Each one says truthfully how far it got.
import { sentences, t } from '$lib/i18n/index.svelte.ts';
import type { Pin, PinId } from '$lib/api/types.ts';
import { BackupError, exportCollection, FILE_MIME, fileName, LIMITS } from '$lib/data/backup.ts';
import { library } from '$lib/data/library.svelte.ts';
import { MAX_PACKED, pack, shareAddress, shareLink } from '$lib/data/share-link.ts';
import { send } from '$lib/api/request.ts';
import { ApiError } from '$lib/api/types.ts';
import type { Collection, SaveResult } from '$lib/data/model.ts';
import { exportFile, shareFile } from '$lib/native/files.ts';
import { codeOf, Device, Router, type NativeCode } from '$lib/native/index.ts';
import {
	downloadedOne, nativeReason, nativeText, notSaved, offerUndo, sayDownloaded, toast, toPhone, untried, working, type Downloaded
} from '$lib/ui/index.ts';

/** Called before each step. False stops the work there. */
export type Step = (done: number) => boolean;

const why = (r: SaveResult) => t(!r.ok && r.reason === 'full' ? 'job.storageFull' : 'job.retry');

/** What is in a collection now, or null when it is gone. One set for each change: with thousands of pictures, asking the list for each takes seconds. */
function membersOf(id: string): () => Set<PinId> | null {
	let ids: PinId[] | undefined;
	let set: Set<PinId> | null = null;
	return () => {
		const now = library.collections.find((c) => c.id === id)?.pinIds;
		if (now !== ids) set = now ? new Set(now) : null;
		ids = now;
		return set;
	};
}

export async function removeFromCollection(c: Collection, pins: Pin[]): Promise<boolean> {
	const { result, undo } = await library.removeFromCollection(c.id, pins.map((p) => p.id));
	if (!result.ok) {
		toast(sentences(t('job.notRemoved'), why(result)));
		return false;
	}
	const members = membersOf(c.id);
	offerUndo(`remove-${c.id}`, pins, (p) => p.id, undo, {
		say: (all) => ({ text: t('job.removedFrom', { count: all.length, name: c.name }), pins: all }),
		still: (p) => library.isSaved(p.id) && members()?.has(p.id) === false
	});
	return true;
}

/** `unsave`: with the pictures that are in no other collection. */
export async function deleteCollection(c: Collection, unsave = false): Promise<boolean> {
	const before = library.pins.length;
	const { result, undo } = await library.deleteCollection(c.id, unsave);
	if (!result.ok) {
		toast(sentences(t('job.notDeleted'), why(result)));
		return false;
	}
	const { name } = c;
	const gone = before - library.pins.length;
	const pictures = gone > 0 ? t('job.pinsGone', { count: gone }) : c.pinIds.length > 0 ? t('job.pinsStay') : '';
	offerUndo(`delete-${c.id}`, [c], () => c.id, undo, {
		say: () => ({ text: sentences(t('job.deleted', { name }), pictures) }),
		still: () => !library.collections.some((now) => now.id === c.id),
		done: t('job.collectionBack', { name })
	});
	return true;
}

/** Adds saved pictures to a collection, and with `from` takes them out of that one. A new one goes again with Undo. */
export async function putInto(c: Collection, pins: Pin[], from?: Collection, isNew = false): Promise<boolean> {
	const there = new Set(c.pinIds);
	const wanted = from ? pins : pins.filter((p) => !there.has(p.id));
	if (wanted.length === 0) {
		toast(t('job.alreadyIn', { count: pins.length, name: c.name }));
		return true;
	}
	const { result, undo } = await library.addToCollection(c.id, wanted, from?.id);
	if (!result.ok) {
		toast(notSaved(result));
		return false;
	}
	const back = async () => {
		const r = await undo();
		const empty = library.collections.some((now) => now.id === c.id && now.pinIds.length === 0);
		return r.ok && isNew && empty ? (await library.deleteCollection(c.id)).result : r;
	};
	const ids = wanted.map((p) => p.id);
	const members = membersOf(c.id);
	offerUndo(from ? `move-${from.id}-${c.id}` : `add-${c.id}`, ids, String, back, {
		say: ({ length: count }) => ({ text: t(from ? 'job.moved' : 'job.added', { count, name: c.name }) }),
		still: (id) => members()?.has(id) === true
	});
	return true;
}

/** The same with a collection that is made for it. */
export async function putIntoNew(name: string, pins: Pin[], from?: Collection): Promise<boolean> {
	const { result, id } = await library.createCollection(name);
	const made = library.collections.find((c) => c.id === id);
	if (!result.ok || !made) {
		toast(notSaved(result));
		return false;
	}
	if (await putInto(made, pins, from, true)) return true;
	await library.deleteCollection(id);
	return false;
}

/** After one of these the next download would fail the same way. */
const HOPELESS = new Set<NativeCode | null>([
	'BLOCKED', 'ROUTE_DOWN', 'OFFLINE', 'NOT_ON_ROUTE', 'STORAGE_FULL', 'STORAGE_ERROR', 'PERMISSION_DENIED', 'NOT_SUPPORTED'
]);

/** Downloads one after another. Returns the pins that are not there; `again` is offered for those. */
export async function downloadAll(pins: Pin[], step: Step = () => true, again?: (left: Pin[]) => unknown): Promise<Pin[]> {
	const left: Pin[] = [];
	let reason: unknown = null;
	let stopped = false;
	const files: Downloaded[] = [];
	for (const [i, pin] of pins.entries()) {
		stopped ||= !step(i);
		if (stopped || HOPELESS.has(codeOf(reason) ?? 'IO')) {
			left.push(pin);
			continue;
		}
		try {
			files.push(await toPhone(pin));
		} catch (e) {
			// An instance was turned on or off. The others are not asked for the other way without a tap.
			if (codeOf(e) === 'CANCELLED') stopped = true;
			else reason = e;
			left.push(pin);
		}
	}
	if (pins.length === 1 && files.length === 1) {
		sayDownloaded(downloadedOne(files[0]), files);
		return left;
	}
	const saved = files.length;
	const stills = files.filter((f) => f.still).length;
	const parts: string[] = [];
	if (left.length === 0) parts.push(t('pin.downloadDoneAll', { count: saved }));
	else parts.push(saved > 0 ? t('job.savedSome', { done: saved, total: pins.length }) : t('job.savedNone'));
	if (stills > 0) parts.push(t('job.stills', { count: stills }));
	if (stopped) parts.push(t('job.stopped'));
	else if (HOPELESS.has(codeOf(reason) ?? 'IO')) {
		const state = codeOf(reason) === 'ROUTE_DOWN' ? await Router.getRoute().catch(() => null) : null;
		parts.push(nativeReason(reason, state?.config));
	} else if (left.length > 0 && saved > 0) parts.push(t('job.othersFailed', { count: left.length }));
	const retry = again && left.length > 0 && !stopped ? { label: t('all.tryAgain'), run: () => again(left), retry: true } : undefined;
	const text = sentences(...parts);
	// It shows what is missing, so a folder would seem to be about that.
	if (retry) toast(text, retry, { pins: left, still: untried('download', left) });
	else if (saved > 0) sayDownloaded(text, files, left.length === 0);
	else toast(text);
	return left;
}

function fileProblem(e: unknown, c: Collection): string {
	if (!(e instanceof BackupError)) return nativeText(e);
	switch (e.problem) {
		case 'too-many':
			return t('job.tooMany', { limit: LIMITS.collection.pins, count: c.pinIds.length });
		case 'too-large':
			return t('job.tooLarge');
		default:
			return t('job.unreadable');
	}
}

/** Why a collection can't be sent as a link or as a file, or null where it can. */
export interface SizeProblems { link: string | null; file: string | null }
export async function sizeProblems(c: Collection): Promise<SizeProblems> {
	try {
		const { body } = await pack(exportCollection(c.id));
		return { link: body.length > MAX_PACKED ? t('library.linkTooBig') : null, file: null };
	} catch (e) {
		const why = fileProblem(e, c);
		return { link: why, file: why };
	}
}

const NO_LINK: Partial<Record<ApiError['kind'], 'job.linkOffline' | 'job.linkInstance'>> = { offline: 'job.linkOffline', 'not-on-route': 'job.linkInstance' };
/** Its link is being made. One at a time, so that no two share menus open on top of each other. */
let sharing: Collection | null = null;

/** Puts the collection on Pinfold's server, encrypted, and shares its link. */
export async function shareAsLink(c: Collection): Promise<void> {
	if (sharing) return void toast(sharing.id === c.id ? t('job.linkMaking') : t('job.linkBusy', { name: sharing.name }));
	sharing = c;
	let over = () => {};
	const asFile = { label: t('library.sendFile'), run: () => shareAsFile(c), retry: true };
	try {
		const { key, body } = await pack(exportCollection(c.id));
		if (body.length > MAX_PACKED) return void toast(t('job.linkTooLarge'), asFile);
		over = working(t('job.linkMaking'));
		const { status } = await send('share', await shareAddress(key), undefined, body);
		if (status !== 200 && status !== 201) throw new ApiError('refused', status);
		over();
		await Device.shareText({ text: shareLink(key) });
	} catch (e) {
		over();
		if (e instanceof BackupError) toast(fileProblem(e, c));
		else if (e instanceof ApiError) toast(t(NO_LINK[e.kind] ?? 'job.linkFailed'), asFile);
		else if (codeOf(e) !== 'CANCELLED') toast(nativeText(e));
	} finally {
		sharing = null;
	}
}

export async function shareAsFile(c: Collection): Promise<void> {
	try {
		await shareFile(fileName(c.name), FILE_MIME, [exportCollection(c.id)]);
	} catch (e) {
		if (codeOf(e) !== 'CANCELLED') toast(fileProblem(e, c));
	}
}

export async function saveAsFile(c: Collection): Promise<void> {
	try {
		if (await exportFile(fileName(c.name), FILE_MIME, [exportCollection(c.id)])) toast(t('job.fileSaved'));
	} catch (e) {
		if (codeOf(e) !== 'CANCELLED') toast(fileProblem(e, c));
	}
}
