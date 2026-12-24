// Links and texts from other apps. Nothing is fetched, saved or opened before the user has agreed to it in the preview.
import { t } from '../i18n/index.svelte.ts';
import { resolveShortLink } from '../api/short-link.ts';
import type { PinterestTarget } from '../api/urls.ts';
import { parseIncoming } from '../data/legacy.ts';
import { Device, type Incoming } from '../native/index.ts';
import { importPath, resultsPath, targetPath } from '../paths.ts';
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

export function handle({ kind, value }: Incoming): Handling {
	const known = parseIncoming(value);
	if (known?.kind === 'legacy-code' || known?.kind === 'legacy-share') return { kind: 'import', path: importPath(known, value) };
	if (known?.kind === 'pinterest') {
		const { target } = known;
		if (target.kind === 'short') return { kind: 'short', url: target.url };
		const path = targetPath(target);
		return path ? { kind: 'target', target, path } : { kind: 'unknown' };
	}
	const words = value.replace(/\s+/g, ' ').trim().slice(0, MAX_WORDS).trim();
	if (kind === 'link' || words === '' || /:\/\//.test(words)) return { kind: 'unknown' };
	return { kind: 'words', words, path: resultsPath(words) };
}

/** Asks where a short link leads. Null = to something that Pinfold cannot open. Throws ApiError. */
export async function lookUp(url: string, signal: AbortSignal): Promise<Preview | null> {
	const target = await resolveShortLink(url, signal);
	const path = target && targetPath(target);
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
		toast(t('link.unknown'));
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
