import { resolveShortLink } from '../api/short-link.ts';
import type { PinterestTarget } from '../api/urls.ts';
import { parseIncoming } from '../data/legacy.ts';
import { boardPath, importPath, personPath, resultsPath, targetPath, type SearchType } from '../paths.ts';

export const SEARCH_TYPES: readonly { key: SearchType; label: string }[] = [
	{ key: 'pins', label: 'Pictures' }, { key: 'videos', label: 'Videos' },
	{ key: 'boards', label: 'Boards' }, { key: 'people', label: 'People' }
];

/** What a pasted link opens. `short` has to be looked up on pin.it first, after the user agreed. */
export type PastedLink =
	| { kind: 'open'; title: string; sub?: string; href: string }
	| { kind: 'short'; title: string; sub: string; url: string };

function open(target: Exclude<PinterestTarget, { kind: 'short' }>): PastedLink {
	switch (target.kind) {
		case 'pin':
			return { kind: 'open', title: 'Open this pin', href: `/pin/${encodeURIComponent(target.id)}` };
		case 'board': {
			const sub = `${target.slug.replaceAll('-', ' ')}, by @${target.username}`;
			return { kind: 'open', title: 'Open this board', sub, href: boardPath(target) };
		}
		case 'profile':
			return { kind: 'open', title: 'Open this profile', sub: `@${target.username}`, href: personPath(target.username) };
		case 'search':
			return { kind: 'open', title: `Search for “${target.query}”`, href: resultsPath(target.query) };
	}
}

/** Null when the text is words to search for. Nothing is requested. */
export function pastedLink(text: string): PastedLink | null {
	// Cheap test first: this runs on each key press.
	if (!/[./]/.test(text)) return null;
	const found = parseIncoming(text);
	if (!found) return null;
	if (found.kind !== 'pinterest') {
		return { kind: 'open', title: 'Open this shared collection', sub: 'You can look at it before you save it.', href: importPath(found, text) };
	}
	const { target } = found;
	if (target.kind !== 'short') return open(target);
	return { kind: 'short', title: 'Look up this link?', sub: 'Pinfold asks Pinterest where it leads.', url: target.url };
}

/** Any other address. It must not be sent anywhere as a search while it is being typed. */
export const looksLikeAddress = (text: string) => /:\/\/|^\s*www\.|^\s*\S+\.\S+\/\S*/i.test(text);

/** One request to pin.it. Null when it leads somewhere Pinfold cannot open. */
export async function lookUpShortLink(url: string): Promise<string | null> {
	const target = await resolveShortLink(url);
	return target && targetPath(target);
}
