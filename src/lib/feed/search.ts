import { goto } from '$app/navigation';
import { searches } from '../data/searches.svelte.ts';
import { linkPath, resultsPath, type SearchType } from '../paths.ts';
import { pastedLink, type PastedLink } from './links.ts';

/** Only pin.it knows where a short link leads. A screen of its own asks, so that the link is not lost when that fails. */
export const openLink = (link: PastedLink): Promise<void> => goto(link.kind === 'open' ? link.href : linkPath(link.url));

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
