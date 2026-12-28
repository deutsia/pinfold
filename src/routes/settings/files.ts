import { date, t } from '$lib/i18n/index.svelte.ts';
import { BackupError, exportAll, FILE_MIME, fileName } from '$lib/data/backup.ts';
import { settings } from '$lib/data/settings.svelte.ts';
import { codeOf, Device } from '$lib/native/index.ts';
import { nativeText, toast } from '$lib/ui/index.ts';

function problem(e: unknown): string {
	if (e instanceof BackupError) {
		return t(e.problem === 'too-large' || e.problem === 'too-many' ? 'settings.fileTooMuch' : 'import.notReady');
	}
	return codeOf(e) === 'STORAGE_FULL' ? t('settings.fileFull') : nativeText(e);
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

/** A day in a sentence, with its year when that is another one. */
export function day(at: number): string {
	const sameYear = new Date(at).getFullYear() === new Date().getFullYear();
	return date(at, { day: 'numeric', month: 'long', year: sameYear ? undefined : 'numeric' });
}

export function lastBackup(): string {
	const at = settings.current.lastBackup;
	if (at === 0) return t('backup.none');
	return new Date(at).toDateString() === new Date().toDateString() ? t('backup.lastToday') : t('backup.last', { date: day(at) });
}

export const saveBackup = () =>
	attempt(async () => {
		const { saved } = await Device.exportFile({ name: fileName(), mime: FILE_MIME, text: exportAll() });
		if (!saved) return;
		await settings.set({ lastBackup: Date.now() });
		toast(t('backup.saved'));
	});

export const sendBackup = () => attempt(() => Device.shareFile({ name: fileName(), mime: FILE_MIME, text: exportAll() }));

export const saveDamaged = (parts: { key: string; text: string }[]) =>
	attempt(async () => {
		const text = parts.map((p) => `${p.key}\n${p.text}\n`).join('\n');
		const { saved } = await Device.exportFile({ name: 'pinfold-old-data.txt', mime: 'text/plain', text });
		if (saved) toast(t('job.fileSaved'));
	});
