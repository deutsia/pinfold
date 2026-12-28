import { list, number, t } from '../i18n/index.svelte.ts';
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
	const one = (n: number) => number(n, { useGrouping: false });
	const two = (n: number) => number(n, { minimumIntegerDigits: 2 });
	const h = Math.floor(s / 3600);
	const m = Math.floor(s / 60) % 60;
	return h > 0 ? `${one(h)}:${two(m)}:${two(s % 60)}` : `${one(m)}:${two(s % 60)}`;
}

export function spokenTime(ms: number): string {
	const s = Math.max(0, Math.round(ms / 1000));
	const parts = [
		[Math.floor(s / 3600), 'hour'],
		[Math.floor(s / 60) % 60, 'minute'],
		[s % 60, 'second']
	] as const;
	const some = parts.filter(([n]) => n > 0);
	return list(
		(some.length > 0 ? some : parts.slice(-1)).map(([n, unit]) => number(n, { style: 'unit', unit, unitDisplay: 'long' })),
		{ type: 'unit', style: 'narrow' }
	);
}

/** The one mark at the bottom of a tile, or null. */
export function pinMark(pin: Pin): string | null {
	if (pin.video) return pin.video.durationMs > 0 ? clock(pin.video.durationMs) : t('pin.video');
	if (pin.gif) return t('pin.gif');
	if (pin.slides.length > 1) return t('pin.slides', { number: 1, total: pin.slides.length });
	const { w, h } = pinSize(pin);
	return w > 0 && h / w > MAX_RATIO ? t('pin.long') : null;
}

function cut(text: string, max: number): string {
	if (text.length <= max) return text;
	const part = text.slice(0, max - 1);
	const space = part.lastIndexOf(' ');
	return `${(space > max * 0.6 ? part.slice(0, space) : part).trimEnd()}…`;
}

export const pinName = (pin: Pin) => cut(pin.alt.trim() || pin.title.trim() || t('pin.picture'), 120);
/** As written by who posted it, for eyes. */
export const pinTitle = (pin: Pin) => pin.title.trim() || pinName(pin);

/** What a screen reader says for a tile. */
export function pinLabel(pin: Pin, saved: boolean): string {
	const about = [pinName(pin)];
	if (pin.video) about.push(pin.video.durationMs > 0 ? t('spoken.videoLength', { time: spokenTime(pin.video.durationMs) }) : t('spoken.video'));
	else if (pin.gif) about.push(t('spoken.gif'));
	else if (pin.slides.length > 1) about.push(t('spoken.pictures', { count: pin.slides.length }));
	if (saved) about.push(t('spoken.saved'));
	return list(about, { type: 'unit' });
}
