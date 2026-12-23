import type { Pin } from '../api/types.ts';
import { hidden } from '../data/hidden.svelte.ts';
import { settings } from '../data/settings.svelte.ts';

/** Why a picture is not shown. `hidden` comes first: turning a filter off does not bring those back. */
export type LeftOut = 'hidden' | 'ai' | 'products';

/** The one filter for everything that comes from Pinterest. The library is never filtered. Null = shown. */
export function leftOut(pin: Pin): LeftOut | null {
	const { hideAi, hideShopping } = settings.current;
	if (!hidden.allows(pin)) return 'hidden';
	if (hideAi && pin.aiMarked) return 'ai';
	return hideShopping && pin.shopping ? 'products' : null;
}
export const allowPin = (pin: Pin): boolean => leftOut(pin) === null;
