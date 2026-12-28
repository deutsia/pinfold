import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ApiError } from '../../src/lib/api/types.ts';
import { health } from '../../src/lib/instance-health.svelte.ts';

let undo: (() => void)[] = [];
const later = (stop: () => void) => (undo.push(stop), stop);
const giveUp = (...names: string[]) => names.map((n) => later(health.gaveUp(n, () => {})));

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('navigator', { onLine: true });
	health.forget();
	later(health.line());
});
afterEach(() => {
	for (const stop of undo.splice(0)) stop();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

test('nothing is known before something was asked for', () => {
	expect([health.answers, health.failing, health.slow, health.searchError]).toEqual([null, false, false, null]);
});

test('a few lost pictures are no reason to complain, three different ones are, and one that comes ends it', () => {
	giveUp('a', 'b');
	// The same picture, tried again by hand.
	giveUp('b', 'b');
	expect([health.failing, health.answers]).toEqual([false, null]);
	giveUp('c');
	expect([health.failing, health.answers]).toEqual([true, false]);
	// So soon it was on the phone already.
	health.came(20, false);
	expect(health.failing).toBe(true);
	health.came(1500, false);
	expect([health.failing, health.answers]).toEqual([false, true]);
});

test('trying again asks for all of them, and the line stays until it is known how that went', () => {
	const tried: string[] = [];
	const stops = ['a', 'b', 'c'].map((n) => {
		const off: () => void = later(health.gaveUp(n, () => {
			off();
			tried.push(n);
			ends.push(later(health.loading()));
		}));
		return off;
	});
	const ends: (() => void)[] = [];
	expect(health.busy).toBe(false);
	health.retryPictures();
	expect(tried).toEqual(['a', 'b', 'c']);
	expect(stops).toHaveLength(3);
	expect([health.failing, health.busy]).toEqual([true, true]);
	health.came(10, true);
	expect(health.failing).toBe(false);
});

test('only screens with the line count, and only while the phone has a connection', () => {
	undo.pop()!();
	giveUp('a', 'b', 'c');
	expect([health.failing, health.answers]).toEqual([false, null]);
	later(health.line());
	vi.stubGlobal('navigator', { onLine: false });
	giveUp('d', 'e', 'f');
	expect([health.failing, health.answers]).toEqual([false, null]);
});

test('slow is said after 8 seconds without any picture, not for a straggler', () => {
	const first = later(health.loading());
	vi.advanceTimersByTime(7000);
	expect(health.slow).toBe(false);
	vi.advanceTimersByTime(1100);
	expect(health.slow).toBe(true);
	health.came(8100, false);
	first();
	expect(health.slow).toBe(false);

	const ends = Array.from({ length: 6 }, () => later(health.loading()));
	for (const end of ends.slice(1)) {
		vi.advanceTimersByTime(4000);
		health.came(4000, false);
		end();
		expect(health.slow).toBe(false);
	}
	vi.advanceTimersByTime(20_000);
	expect(health.slow).toBe(false);
	for (let i = 0; i < 3; i++) later(health.loading());
	vi.advanceTimersByTime(9000);
	expect(health.slow).toBe(true);
});

test('the last search decides, but not when it was the phone or another one was answered meanwhile', () => {
	health.searching()(new ApiError('offline'));
	health.searching()(new ApiError('cancelled'));
	expect(health.answers).toBe(null);
	health.searching()(new ApiError('refused', 502));
	expect(health.searchError?.status).toBe(502);
	expect(health.answers).toBe(false);
	const slower = health.searching();
	vi.advanceTimersByTime(500);
	health.searching()(null);
	expect(health.answers).toBe(true);
	slower(new ApiError('timeout'));
	expect(health.answers).toBe(true);
	health.forget();
	expect(health.answers).toBe(null);
});

test('a check by hand counts: a picture that came ends the complaint, and none is one', () => {
	giveUp('a', 'b', 'c');
	health.checked(null, true);
	expect([health.answers, health.noPictures]).toEqual([true, false]);
	health.checked(null, false);
	expect([health.answers, health.noPictures, health.searchError]).toEqual([false, true, null]);
	health.came(1500, false);
	expect(health.answers).toBe(true);
	vi.advanceTimersByTime(10);
	health.checked(new ApiError('route-down'), false);
	expect([health.answers, health.searchError?.kind]).toEqual([false, 'route-down']);
	health.forget();
	health.checked(new ApiError('offline'), false);
	expect(health.answers).toBe(null);
});
