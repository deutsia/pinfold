import type { DeviceCode } from './device.ts';
import type { RouterCode } from './router.ts';

export type StoreCode = 'STORAGE_FULL' | 'STORAGE_ERROR';
export type PlayerCode = 'NOT_ON_ROUTE' | 'PLAYBACK';
export type NativeCode = RouterCode | DeviceCode | StoreCode | PlayerCode;

/** Plugins reject with an Error that carries `code`. Null when the error did not come from a plugin. */
export function codeOf(e: unknown): NativeCode | null {
	const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : null;
	return typeof code === 'string' && code !== '' ? (code as NativeCode) : null;
}
