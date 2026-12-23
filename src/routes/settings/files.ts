import { BackupError, exportAll, FILE_MIME, fileName } from '$lib/data/backup.ts';
import { codeOf, Device } from '$lib/native/index.ts';
import { nativeText, toast } from '$lib/ui/index.ts';

function problem(e: unknown): string {
	if (e instanceof BackupError) {
		return e.problem === 'too-large' || e.problem === 'too-many'
			? 'There is too much in it for one file.'
			: 'Your library is not loaded yet. Try again.';
	}
	return codeOf(e) === 'STORAGE_FULL' ? "Not finished. The phone's storage is full." : nativeText(e);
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
