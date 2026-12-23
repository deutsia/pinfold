import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ApiError } from '../../src/lib/api/types.ts';
import { describe as failureText, lockedFor } from '../../src/lib/ui/failure.ts';
import { clock, learnSize, pinLabel, pinMark, pinSize, spokenTime } from '../../src/lib/ui/pin-info.ts';
import { nativeText } from '../../src/lib/ui/pin-actions.ts';
import { samplePin } from './kit/data.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test('time as text and as speech', () => {
	expect([17_000, 725_000, 3_723_000, 0].map(clock)).toEqual(['0:17', '12:05', '1:02:03', '0:00']);
	expect([17_000, 61_000, 3_600_000, 0].map(spokenTime)).toEqual(['17 seconds', '1 minute 1 second', '1 hour', '0 seconds']);
});

test('the mark and the spoken name of a tile', () => {
	const plain = samplePin(0);
	const video = { url: 'x', type: 'hls', durationMs: 17_000, w: 1, h: 1 } as const;
	const slides = [plain.image, plain.image, plain.image, plain.image];
	const long = { sizes: [{ url: 'x', w: 100, h: 400 }], original: null };
	expect(pinMark(plain)).toBeNull();
	expect(pinMark({ ...plain, video })).toBe('0:17');
	expect(pinMark({ ...plain, video: { ...video, durationMs: 0 } })).toBe('Video');
	expect(pinMark({ ...plain, gif: { url: 'x', w: 1, h: 1 } })).toBe('GIF');
	expect(pinMark({ ...plain, slides })).toBe('1/4');
	expect(pinMark({ ...plain, image: long })).toBe('Long');

	expect(pinLabel({ ...plain, alt: ' A jug ', video }, true)).toBe('A jug, video, 17 seconds, saved');
	expect(pinLabel({ ...plain, alt: '', slides }, false)).toBe('Hills after rain, 4 pictures');
	expect(pinLabel({ ...plain, alt: '', title: '' }, false)).toBe('Picture');
	expect(pinLabel({ ...plain, alt: 'word '.repeat(60) }, false).length).toBeLessThanOrEqual(120);
});

test('a size learned from the file is used only when the pin has none', () => {
	const old = samplePin(900, { image: { sizes: [{ url: 'x', w: 0, h: 0 }], original: null } });
	expect(pinSize(old)).toEqual({ w: 0, h: 0 });
	learnSize(old, 200, 300);
	expect(pinSize(old)).toEqual({ w: 200, h: 300 });
	const known = samplePin(0);
	learnSize(known, 1, 1);
	expect(pinSize(known).w).toBe(736);
});

test('with an instance on, every failure names the instance, and offers its settings', () => {
	const on = (base: string) => ({ mode: 'instance', base }) as const;
	const down = (base: string) => failureText('route-down', on(base));
	for (const base of ['http://abc.onion', 'http://abc.i2p/x', 'https://bn.example.org']) {
		expect(down(base).title).toBe('The instance is not answering.');
		for (const kind of ['route-down', 'refused', 'unreadable', 'timeout'] as const) {
			const text = failureText(kind, on(base));
			expect(text.remedies).toEqual(['retry', 'instance']);
			expect(text.title + text.text).not.toMatch(/Pinterest/);
		}
	}
	expect(down('http://abc.onion').text).toMatch(/Tor app/);
	expect(down('http://abc.i2p/x').text).toMatch(/I2P app/);
	expect(down('https://bn.example.org').text).toMatch(/pick another/);
	expect(nativeText(Object.assign(new Error('ROUTE_DOWN'), { code: 'ROUTE_DOWN' }), on('http://a.i2p'))).toBe('The instance is not answering.');
	expect(failureText('route-down')).toMatchObject({ title: 'Pinterest cannot be reached right now.', remedies: ['retry'] });
});

test('after a refusal the retry stays locked for the asked time', () => {
	const e = new ApiError('refused', 429, 30_000);
	expect(lockedFor(e)).toBe(30_000);
	vi.advanceTimersByTime(20_000);
	expect(lockedFor(e)).toBe(10_000);
	vi.advanceTimersByTime(20_000);
	expect(lockedFor(e)).toBe(0);
	expect(lockedFor(new ApiError('refused', 403))).toBe(15_000);
	expect(lockedFor(new ApiError('timeout'))).toBe(0);
});
