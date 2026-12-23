import type { Pin } from '../api/types.ts';
import { MAX_RATIO, type Size } from '../list/layout.ts';

const learned = new Map<string, Size>();

/** For old saved pins that came without a size. Used the next time a grid is laid out from the start. */
export function learnSize(pin: Pin, w: number, h: number): void {
	if (w > 0 && h > 0 && knownSize(pin) === null) learned.set(pin.id, { w, h });
}

function knownSize({ image }: Pin): Size | null {
	return image.sizes.findLast((s) => s.w > 0 && s.h > 0) ?? (image.original?.w && image.original.h ? image.original : null);
}

export function pinSize(pin: Pin): Size {
	return knownSize(pin) ?? learned.get(pin.id) ?? { w: 0, h: 0 };
}

/** 0:17, 12:05, 1:02:03 */
export function clock(ms: number): string {
	const s = Math.max(0, Math.round(ms / 1000));
	const two = (n: number) => String(n).padStart(2, '0');
	const h = Math.floor(s / 3600);
	const m = Math.floor(s / 60) % 60;
	return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function spokenTime(ms: number): string {
	const s = Math.max(0, Math.round(ms / 1000));
	const parts = [
		[Math.floor(s / 3600), 'hour'],
		[Math.floor(s / 60) % 60, 'minute'],
		[s % 60, 'second']
	] as const;
	return parts.filter(([n]) => n > 0).map(([n, unit]) => count(n, unit)).join(' ') || '0 seconds';
}

/** The one mark at the bottom of a tile, or null. */
export function pinMark(pin: Pin): string | null {
	if (pin.video) return pin.video.durationMs > 0 ? clock(pin.video.durationMs) : 'Video';
	if (pin.gif) return 'GIF';
	if (pin.slides.length > 1) return `1/${pin.slides.length}`;
	const { w, h } = pinSize(pin);
	return w > 0 && h / w > MAX_RATIO ? 'Long' : null;
}

function cut(text: string, max: number): string {
	if (text.length <= max) return text;
	const part = text.slice(0, max - 1);
	const space = part.lastIndexOf(' ');
	return `${(space > max * 0.6 ? part.slice(0, space) : part).trimEnd()}…`;
}

export const pinName = (pin: Pin) => cut(pin.alt.trim() || pin.title.trim() || 'Picture', 120);

/** What a screen reader says for a tile. */
export function pinLabel(pin: Pin, saved: boolean): string {
	const about = [pinName(pin)];
	if (pin.video) about.push(pin.video.durationMs > 0 ? `video, ${spokenTime(pin.video.durationMs)}` : 'video');
	else if (pin.gif) about.push('moving picture');
	else if (pin.slides.length > 1) about.push(`${pin.slides.length} pictures`);
	if (saved) about.push('saved');
	return about.join(', ');
}
