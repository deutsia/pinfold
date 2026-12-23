// Links and texts from other apps. Nothing is fetched, saved or opened before the user has agreed to it in the preview.
import { isNumericId } from '../api/ids.ts';
import { refused, toApiError } from '../api/request.ts';
import { ApiError } from '../api/types.ts';
import { parsePinterestLink, type PinterestTarget } from '../api/urls.ts';
import { parseIncoming } from '../data/legacy.ts';
import { Device, Router, type Incoming } from '../native/index.ts';
import { toast } from '../ui/index.ts';
import { openScreen } from './moves.svelte.ts';

type Found = Exclude<PinterestTarget, { kind: 'short' }>;

export type Preview =
	| { kind: 'target'; target: Found; path: string }
	/** Only its own service knows where a short link leads. */
	| { kind: 'short'; url: string }
	/** No known link in it. */
	| { kind: 'words'; words: string; path: string };

/** The import screen asks by itself before it fetches or saves anything. */
export type Handling = Preview | { kind: 'import'; path: string } | { kind: 'unknown' };

const MAX_WORDS = 100;

export function pathOf(target: Found): string | null {
	const part = encodeURIComponent;
	switch (target.kind) {
		case 'pin':
			// Pinterest does not answer for the other kind of id.
			return isNumericId(target.id) ? `/pin/${target.id}` : null;
		case 'board':
			return `/board/${part(target.username)}/${part(target.slug)}`;
		case 'profile':
			return `/person/${part(target.username)}`;
		case 'search':
			return `/search/results?q=${part(target.query)}`;
	}
}

export function handle({ kind, value }: Incoming): Handling {
	const known = parseIncoming(value);
	if (known?.kind === 'legacy-code') return { kind: 'import', path: `/import?code=${encodeURIComponent(known.code)}` };
	if (known?.kind === 'legacy-share') return { kind: 'import', path: `/import?share=${encodeURIComponent(value.trim())}` };
	if (known?.kind === 'pinterest') {
		const { target } = known;
		if (target.kind === 'short') return { kind: 'short', url: target.url };
		const path = pathOf(target);
		return path ? { kind: 'target', target, path } : { kind: 'unknown' };
	}
	const words = value.replace(/\s+/g, ' ').trim().slice(0, MAX_WORDS).trim();
	if (kind === 'link' || words === '' || /:\/\//.test(words)) return { kind: 'unknown' };
	return { kind: 'words', words, path: `/search/results?q=${encodeURIComponent(words)}` };
}

let lookups = 0;

/** Asks where a short link leads. Null = to something that Pinfold cannot open. Throws ApiError. */
export async function lookUp(url: string, signal: AbortSignal): Promise<Preview | null> {
	const id = `short-${++lookups}`;
	const stop = () => void Router.cancel({ id }).catch(() => {});
	signal.addEventListener('abort', stop, { once: true });
	const { location, status } = await Router.request({ id, kind: 'short-link', url })
		.catch((e: unknown) => {
			throw toApiError(e);
		})
		.finally(() => signal.removeEventListener('abort', stop));
	if (status === 404 || status === 410) throw new ApiError('not-found', status);
	if (status === 403 || status === 429 || status >= 500) throw refused(status);
	const target = location ? parsePinterestLink(location) : null;
	if (!target || target.kind === 'short') return null;
	const path = pathOf(target);
	return path ? { kind: 'target', target, path } : null;
}

let preview = $state.raw<Preview | null>(null);

export const incoming = {
	get preview() {
		return preview;
	},
	show(next: Preview | null) {
		preview = next;
	}
};

export function receive(i: Incoming): void {
	const h = handle(i);
	if (h.kind === 'unknown') {
		preview = null;
		toast('Pinfold cannot open this link.');
	} else if (h.kind === 'import') {
		preview = null;
		void openScreen(h.path);
	} else preview = h;
}

/** Android keeps what arrives until this is called, so call it when the screens are there. */
export function listen(): () => void {
	const listening = Device.addListener('incoming', (i) => receive(i));
	return () => void listening.then((l) => l.remove()).catch(() => {});
}
