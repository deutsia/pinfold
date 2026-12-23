import type { Size } from '../list/layout.ts';

/** How a picture lies in the viewer: its size against "just fits", and its middle against the middle of the screen. */
export interface View { s: number; x: number; y: number }
export interface Point { x: number; y: number }

export const REST: View = { s: 1, x: 0, y: 0 };
export const MAX_ZOOM = 5;
export const TAP_ZOOM = 2.5;

/** The largest size with this shape (height / width) inside the area. */
export function fitInside(ratio: number, { w, h }: Size): Size {
	return w * ratio <= h ? { w, h: w * ratio } : { w: h / ratio, h };
}

const between = (n: number, most: number) => Math.min(most, Math.max(-most, n)) || 0;

/** No smaller than the screen, no larger than 5 times, and no empty space beside a picture that is wider than the screen. */
export function limit(v: View, fit: Size, area: Size): View {
	const s = Math.min(MAX_ZOOM, Math.max(1, v.s));
	return {
		s,
		x: between(v.x, Math.max(0, (fit.w * s - area.w) / 2)),
		y: between(v.y, Math.max(0, (fit.h * s - area.h) / 2))
	};
}

/** Changes the zoom so that what lies under `from` comes to lie under `to`. */
export function zoomAt(v: View, s: number, from: Point, to: Point = from): View {
	const k = s / v.s;
	return { s, x: to.x - (from.x - v.x) * k, y: to.y - (from.y - v.y) * k };
}
