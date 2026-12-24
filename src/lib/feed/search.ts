import { t } from '../i18n/index.svelte.ts';
import { goto } from '$app/navigation';
import { searches } from '../data/searches.svelte.ts';
import { describe, toast } from '../ui/index.ts';
import { Router } from '../native/index.ts';
import { toApiError } from '../api/index.ts';
import { resultsPath, type SearchType } from '../paths.ts';
import { lookUpShortLink, pastedLink, type PastedLink } from './links.ts';

export async function openLink(link: PastedLink): Promise<void> {
	if (link.kind === 'open') return goto(link.href);
	toast(t('link.lookingUp'));
	try {
		const href = await lookUpShortLink(link.url);
		if (href) await goto(href);
		else toast(t('link.leadsNowhere'));
	} catch (e) {
		const { config } = await Router.getRoute().catch(() => ({ config: null }));
		toast(describe(toApiError(e).kind, config).title);
	}
}

/** Enter in the field, or a tap on a suggestion. A pasted link is opened, a short one only with its own button. */
export async function startSearch(text: string, type: SearchType = 'pins'): Promise<boolean> {
	const q = text.trim();
	if (q === '') return false;
	const link = pastedLink(q);
	if (link) {
		if (link.kind === 'short') return false;
		await openLink(link);
		return true;
	}
	void searches.add(q);
	await goto(resultsPath(q, type));
	return true;
}
