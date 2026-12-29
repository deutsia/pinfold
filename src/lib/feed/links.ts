import { t } from '../i18n/index.svelte.ts';
import { resolveShortLink } from '../api/short-link.ts';
import type { PinterestTarget } from '../api/urls.ts';
import { parseIncoming } from '../data/legacy.ts';
import { mentionsShare } from '../data/share-link.ts';
import { boardPath, importPath, personPath, resultsPath, targetPath, type SearchType } from '../paths.ts';

export const searchTypes = (): { key: SearchType; label: string }[] => [
	{ key: 'pins', label: t('search.pictures') }, { key: 'videos', label: t('search.videos') },
	{ key: 'boards', label: t('search.boards') }, { key: 'people', label: t('search.people') }
];

/** What a pasted link opens. `short` has to be looked up on pin.it first. */
export type PastedLink =
	| { kind: 'open'; title: string; sub?: string; href: string }
	| { kind: 'short'; title: string; sub: string; url: string };

function open(target: Exclude<PinterestTarget, { kind: 'short' }>): PastedLink {
	switch (target.kind) {
		case 'pin':
			return { kind: 'open', title: t('link.openPin'), href: `/pin/${encodeURIComponent(target.id)}` };
		case 'board': {
			const sub = t('link.boardBy', { board: target.slug.replaceAll('-', ' '), name: `@${target.username}` });
			return { kind: 'open', title: t('link.openBoard'), sub, href: boardPath(target) };
		}
		case 'profile':
			return { kind: 'open', title: t('link.openProfile'), sub: `@${target.username}`, href: personPath(target.username) };
		case 'search':
			return { kind: 'open', title: t('search.for', { words: target.query }), href: resultsPath(target.query, target.type) };
	}
}

/** Null when the text is words to search for. Nothing is requested. */
export function pastedLink(text: string): PastedLink | null {
	// Cheap test first: this runs on each key press.
	if (!/[./]/.test(text)) return null;
	const found = parseIncoming(text);
	if (!found) return null;
	if (found.kind !== 'pinterest') {
		return { kind: 'open', title: t('link.openShared'), sub: t('link.openSharedText'), href: importPath(found, text) };
	}
	const { target } = found;
	if (target.kind !== 'short') return open(target);
	return { kind: 'short', title: t('link.openShort'), sub: t('link.shortText'), url: target.url };
}

/** Any other address. It must not be sent anywhere as a search while it is being typed. */
export const looksLikeAddress = (text: string) => mentionsShare(text) || /:\/\/|^\s*www\.|^\s*\S+\.\S+\/\S*/i.test(text);

/** One request to pin.it. Null when it leads somewhere Pinfold cannot open. */
export async function lookUpShortLink(url: string, signal?: AbortSignal): Promise<string | null> {
	const target = await resolveShortLink(url, signal);
	return target && targetPath(target);
}
