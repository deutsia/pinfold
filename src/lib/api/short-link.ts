import { Router } from '../native/index.ts';
import { refused, toApiError } from './request.ts';
import { ApiError } from './types.ts';
import { parsePinterestLink, type PinterestTarget } from './urls.ts';

let count = 0;

/** pin.it only knows the next address, which knows the rest. Any other one is never asked. */
function shortener(location: string | null, url: string): string | null {
	const next = `https://api.pinterest.com/url_shortener/${url.split('/')[3]}/redirect/`;
	return location === next ? next : null;
}

/** Two requests: to pin.it and to where it sends every link. The address at the end is read but not loaded. Null when it leads to something that Pinfold cannot open. Throws ApiError. */
export async function resolveShortLink(url: string, signal?: AbortSignal): Promise<Exclude<PinterestTarget, { kind: 'short' }> | null> {
	const id = `short-${++count}`;
	const stop = () => void Router.cancel({ id }).catch(() => {});
	signal?.addEventListener('abort', stop, { once: true });
	const ask = async (address: string) => {
		const { location, status } = await Router.request({ id, kind: 'short-link', url: address }).catch((e: unknown) => {
			throw toApiError(e);
		});
		if (status === 404 || status === 410) throw new ApiError('not-found', status);
		if (status === 403 || status === 429 || status >= 500) throw refused(status);
		return location;
	};
	try {
		let location = await ask(url);
		const next = shortener(location, url);
		if (next && signal?.aborted) throw new ApiError('cancelled');
		if (next) location = await ask(next);
		// Only what it shows is kept: the address also names who shared the link.
		const target = location ? parsePinterestLink(location) : null;
		return target && target.kind !== 'short' ? target : null;
	} finally {
		signal?.removeEventListener('abort', stop);
	}
}
