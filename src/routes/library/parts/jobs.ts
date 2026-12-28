// What can be done to several pins at once. Each one says truthfully how far it got.
import { sentences, t } from '$lib/i18n/index.svelte.ts';
import type { Pin } from '$lib/api/types.ts';
import { BackupError, exportCollection, FILE_MIME, fileName, LIMITS } from '$lib/data/backup.ts';
import { library } from '$lib/data/library.svelte.ts';
import { MAX_PACKED, pack, shareAddress, shareLink } from '$lib/data/share-link.ts';
import { send } from '$lib/api/request.ts';
import { ApiError } from '$lib/api/types.ts';
import type { Collection, SaveResult } from '$lib/data/model.ts';
import { codeOf, Device, Router, type NativeCode } from '$lib/native/index.ts';
import { nativeReason, nativeText, notSaved, offerUndo, toast, toGallery, untried } from '$lib/ui/index.ts';

/** Called before each step. False stops the work there. */
export type Step = (done: number) => boolean;

const why = (r: SaveResult) => t(!r.ok && r.reason === 'full' ? 'job.storageFull' : 'job.retry');

export async function removeFromCollection(c: Collection, pins: Pin[]): Promise<boolean> {
	const { result, undo } = await library.removeFromCollection(c.id, pins.map((p) => p.id));
	if (!result.ok) {
		toast(sentences(t('job.notRemoved'), why(result)));
		return false;
	}
	offerUndo(`remove-${c.id}`, pins, (p) => p.id, undo, {
		say: (all) => ({ text: t('job.removedFrom', { count: all.length, name: c.name }), pins: all }),
		still: (p) => library.isSaved(p.id) && library.collections.some((now) => now.id === c.id && !now.pinIds.includes(p.id))
	});
	return true;
}

export async function deleteCollection(c: Collection): Promise<boolean> {
	const { result, undo } = await library.deleteCollection(c.id);
	if (!result.ok) {
		toast(sentences(t('job.notDeleted'), why(result)));
		return false;
	}
	const { name } = c;
	const text = sentences(t('job.deleted', { name }), c.pinIds.length > 0 ? t('job.pinsStay') : '');
	offerUndo(`delete-${c.id}`, [c], () => c.id, undo, {
		say: () => ({ text }),
		still: () => !library.collections.some((now) => now.id === c.id),
		done: t('job.collectionBack', { name })
	});
	return true;
}

export async function addToCollection(c: Collection, pins: Pin[], step: Step = () => true): Promise<boolean> {
	const missing = pins.filter((p) => !c.pinIds.includes(p.id));
	if (missing.length === 0) {
		toast(t('job.alreadyIn', { count: pins.length, name: c.name }));
		return true;
	}
	let done = 0;
	let problem: SaveResult | null = null;
	// Each one goes to the front, so the first is added last.
	for (const pin of missing.toReversed()) {
		if (!step(done)) break;
		const r = await library.save(pin, c.id);
		if (!r.ok) {
			problem = r;
			break;
		}
		done++;
	}
	if (done === missing.length) toast(t('job.added', { count: done, name: c.name }));
	else if (done > 0) toast(sentences(t('job.addedSome', { done, total: missing.length, name: c.name }), problem ? why(problem) : ''));
	else toast(problem ? notSaved(problem) : t('job.nothingAdded'));
	return done === missing.length;
}

/** After one of these the next download would fail the same way. */
const HOPELESS = new Set<NativeCode | null>([
	'BLOCKED', 'ROUTE_DOWN', 'OFFLINE', 'NOT_ON_ROUTE', 'STORAGE_FULL', 'STORAGE_ERROR', 'PERMISSION_DENIED', 'NOT_SUPPORTED'
]);

/** Saves to the gallery one after another. Returns the pins that are not there; `again` is offered for those. */
export async function downloadAll(pins: Pin[], step: Step = () => true, again?: (left: Pin[]) => unknown): Promise<Pin[]> {
	const left: Pin[] = [];
	let reason: unknown = null;
	let stopped = false;
	let stills = 0;
	for (const [i, pin] of pins.entries()) {
		stopped ||= !step(i);
		if (stopped || HOPELESS.has(codeOf(reason) ?? 'IO')) {
			left.push(pin);
			continue;
		}
		try {
			if ((await toGallery(pin)) === 'still') stills++;
		} catch (e) {
			reason = e;
			left.push(pin);
		}
	}
	const saved = pins.length - left.length;
	const parts: string[] = [];
	if (left.length === 0) parts.push(t('job.savedAll', { count: saved }));
	else parts.push(saved > 0 ? t('job.savedSome', { done: saved, total: pins.length }) : t('job.savedNone'));
	if (stills > 0) parts.push(t('job.stills', { count: stills }));
	if (stopped) parts.push(t('job.stopped'));
	else if (HOPELESS.has(codeOf(reason) ?? 'IO')) {
		const state = codeOf(reason) === 'ROUTE_DOWN' ? await Router.getRoute().catch(() => null) : null;
		parts.push(nativeReason(reason, state?.config));
	} else if (left.length > 0) parts.push(t('job.othersFailed'));
	const retry = again && left.length > 0 && !stopped ? { label: t('all.tryAgain'), run: () => again(left), retry: true } : undefined;
	toast(sentences(...parts), retry, retry && { pins: left, still: untried('download', left) });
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

const NO_LINK: Partial<Record<ApiError['kind'], 'job.linkOffline' | 'job.linkInstance'>> = { offline: 'job.linkOffline', 'not-on-route': 'job.linkInstance' };
let sharing = false;

/** Puts the collection on Pinfold's server, encrypted, and shares its link. */
export async function shareAsLink(c: Collection): Promise<void> {
	if (sharing) return;
	sharing = true;
	const asFile = { label: t('library.shareFile'), run: () => shareAsFile(c), retry: true };
	try {
		const { key, body } = await pack(exportCollection(c.id));
		if (body.length > MAX_PACKED) return void toast(t('job.linkTooLarge'), asFile);
		toast(t('job.linkMaking'));
		const { status } = await send('share', await shareAddress(key), undefined, body);
		if (status !== 200 && status !== 201) throw new ApiError('refused', status);
		await Device.shareText({ text: shareLink(key) });
	} catch (e) {
		if (e instanceof BackupError) toast(fileProblem(e, c));
		else if (e instanceof ApiError) toast(t(NO_LINK[e.kind] ?? 'job.linkFailed'), asFile);
		else if (codeOf(e) !== 'CANCELLED') toast(nativeText(e));
	} finally {
		sharing = false;
	}
}

export async function shareAsFile(c: Collection): Promise<void> {
	try {
		await Device.shareFile({ name: fileName(c.name), mime: FILE_MIME, text: exportCollection(c.id) });
	} catch (e) {
		if (codeOf(e) !== 'CANCELLED') toast(fileProblem(e, c));
	}
}

export async function saveAsFile(c: Collection): Promise<void> {
	try {
		const { saved } = await Device.exportFile({ name: fileName(c.name), mime: FILE_MIME, text: exportCollection(c.id) });
		if (saved) toast(t('job.fileSaved'));
	} catch (e) {
		if (codeOf(e) !== 'CANCELLED') toast(fileProblem(e, c));
	}
}
