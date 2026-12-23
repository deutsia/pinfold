import { send } from '$lib/api/request.ts';
import { ApiError } from '$lib/api/types.ts';
import { BackupError, LIMITS, readBackup, type BackupPreview } from '$lib/data/backup.ts';
import { readLegacyShare, type LegacyShare } from '$lib/data/legacy.ts';
import { codeOf, Device, type RouteConfig } from '$lib/native/index.ts';
import { nativeText } from '$lib/ui/index.ts';

export type Found = { kind: 'file'; preview: BackupPreview } | { kind: 'share'; share: LegacyShare };

/** Its message is shown as it is. */
export class ImportProblem extends Error {}

const FILE_TEXT: Record<BackupError['problem'], string> = {
	'not-ready': 'Your library is not loaded yet. Try again.',
	'not-found': 'This file could not be read.',
	'too-large': 'This file is too large for Pinfold.',
	'too-many': 'This file has more entries than Pinfold can take.',
	'not-pinfold': 'This is not a Pinfold file, or it is damaged.',
	newer: 'This file is from a newer Pinfold. Update the app to open it.'
};

/** Reads the text of a file. Changes nothing. */
export function readFile(text: string): Found {
	try {
		return { kind: 'file', preview: readBackup(text) };
	} catch (e) {
		const share = readLegacyShare(text);
		if (share) return { kind: 'share', share };
		throw new ImportProblem(e instanceof BackupError ? FILE_TEXT[e.problem] : FILE_TEXT['not-pinfold']);
	}
}

/** Null when the user chose nothing. */
export async function pickFile(): Promise<Found | null> {
	let text: string | null;
	try {
		({ text } = await Device.importFile({ maxBytes: LIMITS.backup.bytes }));
	} catch (e) {
		const code = codeOf(e);
		if (code === 'CANCELLED') return null;
		if (code === 'TOO_LARGE') throw new ImportProblem(FILE_TEXT['too-large']);
		throw new ImportProblem(code === 'NO_APP' ? nativeText(e) : 'The file could not be opened. Try again.');
	}
	return text === null ? null : readFile(text);
}

/** Gets an old collection from paste.rs. Throws ImportProblem, or ApiError when the connection is the reason. */
export async function getOldShare(url: string, signal: AbortSignal): Promise<LegacyShare> {
	let reply: Awaited<ReturnType<typeof send>>;
	try {
		reply = await send('legacy-share', url, signal);
	} catch (e) {
		// These two would speak of Pinterest, which was not asked.
		if (e instanceof ApiError && (e.kind === 'refused' || e.kind === 'unreadable')) {
			throw new ImportProblem('paste.rs sent something Pinfold cannot use.');
		}
		throw e;
	}
	if (reply.status === 404 || reply.status === 410) throw new ImportProblem('paste.rs does not have this collection any more.');
	if (reply.status === 206) throw new ImportProblem('paste.rs only has a part of this collection, so it cannot be read.');
	if (reply.status !== 200) throw new ImportProblem('paste.rs is not giving out this collection right now. Try again later.');
	const share = readLegacyShare(reply.body);
	if (!share) throw new ImportProblem('What is behind this code is not a Pinfold collection.');
	return share;
}

/** Who learns what when the code is fetched. */
export function whoSees(route: RouteConfig | null): string {
	switch (route?.mode) {
		case 'direct':
			return 'paste.rs and Pinterest see your internet address and what is asked for.';
		case 'tor':
			return 'The requests go through Tor. paste.rs and Pinterest see what is asked for, but not your internet address.';
		case 'proxy':
			return 'The requests go through your proxy. paste.rs and Pinterest see its address and what is asked for.';
		default:
			return '';
	}
}
