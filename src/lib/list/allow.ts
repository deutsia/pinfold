import type { Pin } from '../api/types.ts';
import { hidden } from '../data/hidden.svelte.ts';
import { settings } from '../data/settings.svelte.ts';

/** The one filter for everything that comes from Pinterest. The library is never filtered. */
export function allowPin(pin: Pin): boolean {
	const { hideAi, hideShopping } = settings.current;
	return !(hideAi && pin.aiMarked) && !(hideShopping && pin.shopping) && hidden.allows(pin);
}
