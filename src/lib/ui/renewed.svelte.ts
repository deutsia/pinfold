import { SvelteMap } from 'svelte/reactivity';
import { mediaUrl } from '../api/urls.ts';
import { Router } from '../native/index.ts';

/** How often the copy of a picture on this phone was replaced. By the address without the size. */
const times = new SvelteMap<string, number>();
const nameOf = (address: string) => address.replace(/\/\d+x\//, '/').replace(/\.[a-z]+$/i, '');

/** mediaUrl(), with a number at the end once the copy was replaced, so that the new one is loaded. */
export function shownUrl(canonical: string): string {
	const address = mediaUrl(canonical);
	const n = times.get(nameOf(address));
	return n ? `${address}?${n}` : address;
}

/** From shownUrl(): the copy on this phone and nothing else. Nobody is asked when there is none. */
export const copyOnly = (address: string) => `${address.replace('?', '?own')}${address.includes('?') ? '' : '?own'}`;

/** The user opened this picture. If its copy came from an instance, Pinterest's own takes its place, also on the screen. */
export async function renewCopy(canonical: string): Promise<void> {
	const address = mediaUrl(canonical);
	if (!address) return;
	const { changed } = await Router.renew({ url: canonical }).catch(() => ({ changed: false }));
	if (changed) times.set(nameOf(address), (times.get(nameOf(address)) ?? 0) + 1);
}
