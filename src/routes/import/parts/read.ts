import { t } from '$lib/i18n/index.svelte.ts';
import { send } from '$lib/api/request.ts';
import { ApiError } from '$lib/api/types.ts';
import { BackupError, LIMITS, readBackup, type BackupPreview } from '$lib/data/backup.ts';
import { shareAddress, unpack } from '$lib/data/share-link.ts';
import { readLegacyShare, type LegacyShare } from '$lib/data/legacy.ts';
import { importFile } from '$lib/native/files.ts';
import { codeOf } from '$lib/native/index.ts';
import { nativeText } from '$lib/ui/index.ts';

export type Found = { kind: 'file'; preview: BackupPreview } | { kind: 'share'; share: LegacyShare };

/** Its message is shown as it is. */
export class ImportProblem extends Error {
	/** It may work a little later. */
	readonly passing: boolean;
	constructor(message: string, passing = false) {
		super(message);
		this.passing = passing;
	}
}

const FILE_TEXT = {
	'not-ready': 'import.notReady', 'not-found': 'import.notFound', 'too-large': 'import.tooLarge',
	'too-many': 'import.tooMany', 'not-pinfold': 'import.notPinfold', newer: 'import.newer'
} as const satisfies Record<BackupError['problem'], string>;

/** Reads the text of a file. Changes nothing. */
export function readFile(text: string): Found {
	try {
		return { kind: 'file', preview: readBackup(text) };
	} catch (e) {
		const share = readLegacyShare(text);
		if (share) return { kind: 'share', share };
		throw new ImportProblem(t(FILE_TEXT[e instanceof BackupError ? e.problem : 'not-pinfold']));
	}
}

/** Null when the user chose nothing. */
export async function pickFile(): Promise<Found | null> {
	let text: string | null;
	try {
		text = await importFile(LIMITS.backup.bytes);
	} catch (e) {
		const code = codeOf(e);
		if (code === 'CANCELLED') return null;
		if (code === 'TOO_LARGE') throw new ImportProblem(t('import.tooLarge'));
		throw new ImportProblem(code === 'NO_APP' ? nativeText(e) : t('import.fileFailed'));
	}
	return text === null ? null : readFile(text);
}

/** Gets an old collection from paste.rs. Throws ImportProblem, or ApiError when paste.rs was not reached. */
export async function getOldShare(url: string, signal: AbortSignal): Promise<LegacyShare> {
	let reply: Awaited<ReturnType<typeof send>>;
	try {
		reply = await send('legacy-share', url, signal);
	} catch (e) {
		// These two would speak of Pinterest, which was not asked.
		if (e instanceof ApiError && (e.kind === 'refused' || e.kind === 'unreadable')) {
			throw new ImportProblem(t('import.siteBad'));
		}
		if (e instanceof ApiError && e.kind === 'route-down') throw new ImportProblem(t('import.siteDown'));
		throw e;
	}
	if (reply.status === 404 || reply.status === 410) throw new ImportProblem(t('import.siteGone'));
	if (reply.status === 206) throw new ImportProblem(t('import.sitePart'));
	if (reply.status !== 200) throw new ImportProblem(t('import.siteRefuses'));
	const share = readLegacyShare(reply.body);
	if (!share) throw new ImportProblem(t('import.notCollection'));
	return share;
}

/** Gets a shared collection from Pinfold's server. Throws ImportProblem, or ApiError when the server was not reached. */
export async function getShared(key: string, signal: AbortSignal): Promise<BackupPreview> {
	let reply: Awaited<ReturnType<typeof send>>;
	try {
		reply = await send('share', await shareAddress(key), signal);
	} catch (e) {
		if (e instanceof ApiError && (e.kind === 'refused' || e.kind === 'unreadable' || e.kind === 'route-down')) throw new ImportProblem(t('import.sharedDown'), true);
		throw e;
	}
	if (reply.status === 404) throw new ImportProblem(t('import.sharedGone'));
	if (reply.status !== 200) throw new ImportProblem(t('import.sharedDown'), true);
	try {
		const preview = readBackup(await unpack(key, reply.body, LIMITS.collection.bytes));
		if (preview.kind === 'collection') return preview;
	} catch (e) {
		if (e instanceof BackupError && e.problem === 'newer') throw new ImportProblem(t('import.newer'));
	}
	throw new ImportProblem(t('import.sharedBad'));
}
