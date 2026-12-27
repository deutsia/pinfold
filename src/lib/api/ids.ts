import type { PinId } from './types.ts';

/** The only ids Pinterest's pin and related resources accept. */
export const isNumericId = (id: unknown): id is PinId => typeof id === 'string' && /^\d{1,25}$/.test(id);

/** Seen in most lists. Stable, but answered with "Pin not found" when asked for by id. */
export const isOpaqueId = (id: unknown): id is PinId => typeof id === 'string' && /^e1_[A-Za-z0-9_-]{10,200}$/.test(id);

/** Instances send no ids, so these pins are named after their picture. */
export const isFromInstance = (id: PinId): boolean => id.startsWith('img_');
