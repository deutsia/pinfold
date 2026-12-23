import { Router } from '../native/index.ts';
import { refused, toApiError } from './request.ts';
import { ApiError } from './types.ts';
import { parsePinterestLink, type PinterestTarget } from './urls.ts';

let count = 0;

/** One request to pin.it. Null when it leads to something that Pinfold cannot open. Throws ApiError. */
export async function resolveShortLink(url: string, signal?: AbortSignal): Promise<Exclude<PinterestTarget, { kind: 'short' }> | null> {
	const id = `short-${++count}`;
	const stop = () => void Router.cancel({ id }).catch(() => {});
	signal?.addEventListener('abort', stop, { once: true });
	const { location, status } = await Router.request({ id, kind: 'short-link', url })
		.catch((e: unknown) => {
			throw toApiError(e);
		})
		.finally(() => signal?.removeEventListener('abort', stop));
	if (status === 404 || status === 410) throw new ApiError('not-found', status);
	if (status === 403 || status === 429 || status >= 500) throw refused(status);
	const target = location ? parsePinterestLink(location) : null;
	return target && target.kind !== 'short' ? target : null;
}
