import { BackupError, exportAll, FILE_MIME, fileName, LIMITS, readBackup, type BackupPreview } from '$lib/data/backup.ts';
import { codeOf, Device } from '$lib/native/index.ts';
import { nativeText, toast } from '$lib/ui/index.ts';
import { count } from './change.ts';

function problem(e: unknown): string {
	if (e instanceof BackupError) {
		switch (e.problem) {
			case 'not-pinfold':
				return 'This is not a Pinfold file.';
			case 'newer':
				return 'This file is from a newer version of Pinfold. Update the app first.';
			case 'too-large':
			case 'too-many':
				return 'There is too much in it for one file.';
			case 'not-ready':
			case 'not-found':
				return 'Your library is not loaded yet. Try again.';
		}
	}
	switch (codeOf(e)) {
		case 'TOO_LARGE':
			return 'This file is too large to be from Pinfold.';
		case 'BAD_CONTENT':
			return 'This is not a Pinfold file.';
		case 'STORAGE_FULL':
			return "Not finished. The phone's storage is full.";
		default:
			return nativeText(e);
	}
}

async function write(name: string, mime: string, text: string): Promise<boolean> {
	const { saved } = await Device.exportFile({ name, mime, text });
	if (saved) toast('File saved');
	return saved;
}

async function attempt<T>(run: () => Promise<T>): Promise<T | null> {
	try {
		return await run();
	} catch (e) {
		// A second dialog while the first is still open.
		if (codeOf(e) !== 'CANCELLED') toast(problem(e));
		return null;
	}
}

export const saveBackup = () => attempt(async () => write(fileName(), FILE_MIME, exportAll()));

export const saveDamaged = (parts: { key: string; text: string }[]) =>
	attempt(() => write('pinfold-old-data.txt', 'text/plain', parts.map((p) => `${p.key}\n${p.text}\n`).join('\n')));

/** Null when the user chose nothing, or the file is no good. The reason was then shown. */
export const openBackup = (): Promise<BackupPreview | null> =>
	attempt(async () => {
		const { text } = await Device.importFile({ maxBytes: LIMITS.backup.bytes });
		return text === null ? null : readBackup(text);
	});

/** One line for each kind of thing in the file. */
export function contents({ kind, name, counts, rejected, data }: BackupPreview): string[] {
	const lines: string[] = [];
	if (counts.pins > 0) {
		const known = counts.pins - counts.newPins;
		lines.push(count(counts.pins, 'picture') + (known > 0 ? `, ${known.toLocaleString('en')} already in your library` : ''));
	}
	if (kind === 'collection') lines.push(`The collection “${name}”`);
	else if (counts.collections > 0) lines.push(count(counts.collections, 'collection'));
	if (counts.follows > 0) lines.push(`${counts.follows.toLocaleString('en')} followed`);
	if (counts.hiddenPeople > 0) lines.push(count(counts.hiddenPeople, 'hidden person', 'hidden people'));
	if (counts.hiddenPins > 0) lines.push(count(counts.hiddenPins, 'hidden picture'));
	if (Object.keys(data.settings).length > 0) lines.push('Theme, color and filters. They replace yours');
	if (rejected > 0) lines.push(`${count(rejected, 'entry', 'entries')} left out, because they are damaged`);
	return lines;
}
