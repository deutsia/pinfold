// Links and texts from other apps. Links to Pinterest open; nothing is saved without a yes.
import { t } from '../i18n/index.svelte.ts';
import { parseIncoming } from '../data/legacy.ts';
import { Device, type Incoming } from '../native/index.ts';
import { mentionsShare, SHARE_HOST } from '../data/share-link.ts';
import { importPath, linkPath, resultsPath, targetPath } from '../paths.ts';
import { openAddress, toast } from '../ui/index.ts';
import { openScreen } from './moves.svelte.ts';

export type Handling =
	/** A link the app knows. What is to be imported is shown before anything is fetched or saved. */
	| { kind: 'open'; path: string }
	/** Only its own service knows where a short link leads. */
	| { kind: 'short'; url: string }
	/** No known link in it, so this is asked first. */
	| { kind: 'words'; words: string; path: string }
	/** Pinfold's own website. Android can't tell it from a shared collection, because it does not look at what is after the #. */
	| { kind: 'website' }
	| { kind: 'unknown' };

const MAX_WORDS = 100;
const WEBSITE = /^https?:\/\/pinfold\.deutsia\.com\/?(?:\?[^#]*)?#?$/i;

export function handle({ kind, value }: Incoming): Handling {
	const known = parseIncoming(value);
	if (known?.kind === 'shared' || known?.kind === 'legacy-code' || known?.kind === 'legacy-share') return { kind: 'open', path: importPath(known, value) };
	if (known?.kind === 'pinterest') {
		const { target } = known;
		if (target.kind === 'short') return { kind: 'short', url: target.url };
		const path = targetPath(target);
		return path ? { kind: 'open', path } : { kind: 'unknown' };
	}
	if (kind === 'link' && WEBSITE.test(value)) return { kind: 'website' };
	const words = value.replace(/\s+/g, ' ').trim().slice(0, MAX_WORDS).trim();
	if (kind === 'link' || words === '' || /:\/\//.test(words) || mentionsShare(value)) return { kind: 'unknown' };
	return { kind: 'words', words, path: resultsPath(words) };
}

type Words = Extract<Handling, { kind: 'words' }>;
let asked = $state.raw<Words | null>(null);

/** Words from another app that wait for a yes. */
export const incoming = {
	get asked() {
		return asked;
	},
	close() {
		asked = null;
	}
};

export function receive(i: Incoming): void {
	const h = handle(i);
	asked = h.kind === 'words' ? h : null;
	if (h.kind === 'unknown') toast(t('link.unknown'));
	else if (h.kind === 'website') void openAddress(`${SHARE_HOST}/`);
	else if (h.kind === 'open') void openScreen(h.path);
	else if (h.kind === 'short') void openScreen(linkPath(h.url));
}

/** Also says when a file dialog came to nothing. Android keeps what arrives until this is called, so call it when the screens are there. */
export function listen(): () => void {
	const listening = [
		Device.addListener('incoming', (i) => receive(i)),
		Device.addListener('cutShort', ({ what }) => {
			toast(t(what === 'import' ? 'import.cutShort' : 'import.saveCutShort'), { label: t('place.backup'), run: () => openScreen('/import') });
		})
	];
	return () => {
		for (const l of listening) void l.then((l) => l.remove()).catch(() => {});
	};
}
