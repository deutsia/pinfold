import { t } from '../i18n/index.svelte.ts';
import { Device } from '../native/index.ts';
import { toast } from '../ui/index.ts';

/** Where an error happened, without its message: that can contain a search word or an address. */
export function frames(error: unknown): string[] {
	const stack = error instanceof Error ? (error.stack ?? '') : '';
	return [...stack.matchAll(/([\w.-]+\.js:\d+:\d+)\)?$/gm)].slice(0, 6).map((m) => m[1]);
}

/** Copies what helps to find a fault, in English for whoever reads it. Nothing in it tells what the user looked at. */
export async function copyDetails(problem: string, error?: unknown): Promise<void> {
	const about = await Device.info().catch(() => null);
	const kind = error instanceof Error ? error.name : typeof error;
	const lines = [
		`Pinfold ${about?.version ?? 'unknown version'}`,
		`Android API ${about?.sdk ?? '?'}, WebView ${about?.webView ?? '?'}`,
		`Problem: ${problem}${error === undefined ? '' : `, ${kind}`}`,
		...frames(error)
	];
	try {
		await Device.copyText({ text: lines.join('\n') });
		toast(t('trouble.detailsCopied'));
	} catch {
		toast(t('trouble.detailsFailed'));
	}
}
