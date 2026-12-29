// Addresses of the screens. Everything that comes from outside is encoded here.
import { shareLink } from './data/share-link.ts';
import { isNumericId } from './api/ids.ts';
import type { PinterestTarget } from './api/urls.ts';

export type SearchType = 'pins' | 'videos' | 'boards' | 'people';

export const boardPath = (b: { username: string; slug: string }) =>
	`/board/${encodeURIComponent(b.username)}/${encodeURIComponent(b.slug)}`;
export const personPath = (username: string) => `/person/${encodeURIComponent(username)}`;
export const resultsPath = (q: string, type: SearchType = 'pins') =>
	`/search/results?q=${encodeURIComponent(q.trim().toWellFormed())}&type=${type}`;

/** Where a link to Pinterest leads in the app. Null for a pin that Pinterest does not answer for. */
export function targetPath(target: Exclude<PinterestTarget, { kind: 'short' }>): string | null {
	switch (target.kind) {
		case 'pin':
			return isNumericId(target.id) ? `/pin/${target.id}` : null;
		case 'board':
			return boardPath(target);
		case 'profile':
			return personPath(target.username);
		case 'search':
			return resultsPath(target.query, target.type);
	}
}

/** Looks up where a short link leads, and goes there. */
export const linkPath = (url: string) => `/link?to=${encodeURIComponent(url)}`;

/** The import screen shows what was found and asks before it fetches or saves anything. */
export function importPath(found: { kind: 'shared'; key: string } | { kind: 'legacy-code'; code: string } | { kind: 'legacy-share' }, text: string): string {
	if (found.kind === 'shared') return `/import?link=${encodeURIComponent(shareLink(found.key))}`;
	return found.kind === 'legacy-code' ? `/import?code=${encodeURIComponent(found.code)}` : `/import?share=${encodeURIComponent(text.trim())}`;
}
