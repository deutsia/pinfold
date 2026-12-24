// Codes and links that older versions shared, and what other apps send to this one.
// Reading them never makes a request. The caller asks first, naming the service.
import { t } from '../i18n/index.svelte.ts';
import type { Pin, PinId } from '../api/types.ts';
import { parsePinterestLink, type PinterestTarget } from '../api/urls.ts';
import { readShareLink } from './share-link.ts';
import { isObject, nameOf } from './validate.ts';

const MAX_PINS = 500;
const MAX_TEXT = 2_000_000;

export interface LegacyShare {
	name: string;
	ids: PinId[];
	/** Entries that cannot be loaded: not a Pinterest number, or beyond the 500th. */
	skipped: number;
	/** Those of the ids that came with their picture, so Pinterest is not asked for them. */
	pictures?: Pin[];
}

/** Reads the JSON behind a paste.rs code, or the same JSON packed as base64url. */
export function readLegacyShare(text: string): LegacyShare | null {
	if (text.length > MAX_TEXT) return null;
	const trimmed = text.trim();
	try {
		const json = trimmed.startsWith('{') ? trimmed : atob(trimmed.replace(/-/g, '+').replace(/_/g, '/'));
		const share: unknown = JSON.parse(json);
		if (!isObject(share) || typeof share.n !== 'string' || !Array.isArray(share.p)) return null;
		const all = new Set(share.p.map(String));
		const ids = [...all].filter((id) => /^\d{1,25}$/.test(id)).slice(0, MAX_PINS);
		return { name: nameOf(share.n) || t('library.shared'), ids, skipped: all.size - ids.length };
	} catch {
		return null;
	}
}

export type IncomingTarget =
	/** Has to be fetched as `legacy-share` from this address, after the user agreed. */
	| { kind: 'legacy-code'; code: string; url: string }
	| { kind: 'legacy-share'; share: LegacyShare }
	| { kind: 'pinterest'; target: PinterestTarget };

const CODE = '[A-Za-z0-9](?:[A-Za-z0-9.]{0,31})';
const LINK = new RegExp(`(?:pinfold://import/|https?://paste\\.rs/)(${CODE})/?(?![A-Za-z0-9./_%-])`, 'i');

const codeTarget = (found: string): IncomingTarget => {
	const code = found.replace(/\.+$/, '');
	return { kind: 'legacy-code', code, url: `https://paste.rs/${code}` };
};

/** For links opened from outside and text shared to the app. Null = nothing known in it; treat it as words. */
export function parseIncoming(value: string): IncomingTarget | null {
	const shared = value.length <= MAX_TEXT ? readShareLink(value.slice(0, 50_000)) : null;
	if (shared) return { kind: 'legacy-share', share: { ...shared, name: nameOf(shared.name) || t('library.shared'), skipped: 0 } };
	const link = value.length <= MAX_TEXT ? LINK.exec(value.slice(0, 20_000)) : null;
	if (link) return codeTarget(link[1]);
	const target = parsePinterestLink(value.slice(0, 20_000));
	if (target) return { kind: 'pinterest', target };
	const share = readLegacyShare(value);
	return share && { kind: 'legacy-share', share };
}

/** For the import field, where a code on its own is also accepted. */
export function parseImportField(value: string): IncomingTarget | null {
	const known = parseIncoming(value);
	if (known) return known;
	const text = value.trim();
	return new RegExp(`^${CODE}$`).test(text) ? codeTarget(text) : null;
}
