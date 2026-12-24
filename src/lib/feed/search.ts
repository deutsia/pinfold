import { t } from '../i18n/index.svelte.ts';
import { goto } from '$app/navigation';
import { searches } from '../data/searches.svelte.ts';
import { describe, messages, toast } from '../ui/index.ts';
import { Router } from '../native/index.ts';
import { toApiError } from '../api/index.ts';
import { resultsPath, type SearchType } from '../paths.ts';
import { lookUpShortLink, pastedLink, type PastedLink } from './links.ts';

/** Only pin.it knows where a short link leads, so that one is asked first. */
export async function openLink(link: PastedLink, go: (href: string) => Promise<void> = goto): Promise<void> {
	if (link.kind === 'open') return go(link.href);
	toast(t('link.lookingUp'));
	try {
		const href = await lookUpShortLink(link.url);
		if (!href) return toast(t('link.leadsNowhere'));
		messages.dismiss();
		await go(href);
	} catch (e) {
		const { kind } = toApiError(e);
		if (kind === 'not-on-route') return toast(t('link.notWithInstance'));
		const { config } = await Router.getRoute().catch(() => ({ config: null }));
		toast(describe(kind, config).title);
	}
}

/** Enter in the field, or a tap on a suggestion. A pasted link is opened. */
export async function startSearch(text: string, type: SearchType = 'pins'): Promise<boolean> {
	const q = text.trim();
	if (q === '') return false;
	const link = pastedLink(q);
	if (link) {
		await openLink(link);
		return true;
	}
	void searches.add(q);
	await goto(resultsPath(q, type));
	return true;
}
