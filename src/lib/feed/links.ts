import { ApiError, toApiError } from '../api/index.ts';
import { parsePinterestLink, type PinterestTarget } from '../api/urls.ts';
import { parseIncoming } from '../data/legacy.ts';
import { Router } from '../native/index.ts';

export type SearchType = 'pins' | 'videos' | 'boards' | 'people';
export const SEARCH_TYPES: readonly { key: SearchType; label: string }[] = [
	{ key: 'pins', label: 'Pictures' }, { key: 'videos', label: 'Videos' },
	{ key: 'boards', label: 'Boards' }, { key: 'people', label: 'People' }
];

export function resultsPath(q: string, type: SearchType = 'pins'): string {
	return `/search/results?q=${encodeURIComponent(q.trim().toWellFormed())}&type=${type}`;
}
export const boardPath = (username: string, slug: string) =>
	`/board/${encodeURIComponent(username)}/${encodeURIComponent(slug)}`;
export const personPath = (username: string) => `/person/${encodeURIComponent(username)}`;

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
			return { kind: 'open', title: 'Open this board', sub, href: boardPath(target.username, target.slug) };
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
		return { kind: 'open', title: 'Open Import', sub: 'This is a shared collection. Paste it there.', href: '/import' };
	}
	const { target } = found;
	if (target.kind !== 'short') return open(target);
	return { kind: 'short', title: 'Look up this link?', sub: 'Asks pin.it where it leads.', url: target.url };
}

/** Any other address. It must not be sent anywhere as a search while it is being typed. */
export const looksLikeAddress = (text: string) => /:\/\/|^\s*www\.|^\s*\S+\.\S+\/\S*/i.test(text);

/** One request to pin.it. Null when it leads somewhere Pinfold cannot open. */
export async function lookUpShortLink(url: string): Promise<string | null> {
	const id = `short-${Math.random().toString(36).slice(2)}`;
	let reply: Awaited<ReturnType<typeof Router.request>>;
	try {
		reply = await Router.request({ id, kind: 'short-link', url });
	} catch (e) {
		throw toApiError(e);
	}
	if (reply.status === 404 || reply.status === 410) throw new ApiError('not-found', reply.status);
	if (reply.status === 429 || reply.status === 403 || reply.status >= 500) throw new ApiError('refused', reply.status);
	const target = reply.location ? parsePinterestLink(reply.location) : null;
	if (!target || target.kind === 'short') return null;
	const link = open(target);
	return link.kind === 'open' ? link.href : null;
}
