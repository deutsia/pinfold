import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ApiError } from '../../src/lib/api/types.ts';
import { health } from '../../src/lib/instance-health.svelte.ts';

let undo: (() => void)[] = [];
const later = (stop: () => void) => (undo.push(stop), stop);
const load = () => {
	const end = health.loading();
	later(() => end(false));
	return end;
};
const giveUp = (...names: string[]) => names.map((n) => later(health.gaveUp(n, performance.now(), () => {})));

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
	health.came();
	expect([health.failing, health.answers]).toEqual([false, true]);
});

test('pictures that fail while others come are broken themselves, also when they are tried again alone', () => {
	const wanted = performance.now();
	const names = ['a', 'b', 'c', 'd'];
	vi.advanceTimersByTime(1500);
	health.came();
	vi.advanceTimersByTime(4000);
	for (const n of names) later(health.gaveUp(n, wanted, () => {}));
	expect([health.failing, health.answers]).toEqual([false, true]);
	giveUp(...names);
	expect([health.failing, health.answers]).toEqual([false, true]);
	// Now others are lost as well.
	giveUp('e', 'f', 'g');
	expect([health.failing, health.answers]).toEqual([true, false]);
});

test('trying again asks for all of them, and the line stays until it is known how that went', () => {
	const tried: string[] = [];
	for (const n of ['a', 'b', 'c']) {
		const off: () => void = later(health.gaveUp(n, performance.now(), () => {
			off();
			tried.push(n);
			const end = health.loading();
			later(() => end(false));
		}));
	}
	expect(health.busy).toBe(false);
	health.retryPictures();
	expect(tried).toEqual(['a', 'b', 'c']);
	expect([health.failing, health.busy]).toEqual([true, true]);
	health.came();
	expect(health.failing).toBe(false);
});

test('the line stays while failed boxes are scrolled away, and a new screen starts without it', () => {
	const off = ['a', 'b', 'c'].map((n) => health.gaveUp(n, performance.now(), () => {}));
	for (const stop of off) stop();
	expect([health.failing, health.busy]).toEqual([true, false]);
	undo.pop()!();
	later(health.line());
	expect([health.failing, health.answers]).toEqual([false, false]);
	giveUp('d');
	expect(health.failing).toBe(true);
});

test('a picture page counts without having the line', () => {
	undo.pop()!();
	later(health.watch());
	giveUp('a', 'b', 'c');
	expect([health.failing, health.answers]).toEqual([false, false]);
});

test('the Library does not count, and nothing does without a connection', () => {
	undo.pop()!();
	giveUp('a', 'b', 'c');
	expect([health.failing, health.answers]).toEqual([false, null]);
	later(health.line());
	vi.stubGlobal('navigator', { onLine: false });
	giveUp('d', 'e', 'f');
	expect([health.failing, health.answers]).toEqual([false, null]);
});

test('slow is said after 8 seconds without any picture, not for a straggler', () => {
	const first = load();
	vi.advanceTimersByTime(7000);
	expect(health.slow).toBe(false);
	vi.advanceTimersByTime(1100);
	expect(health.slow).toBe(true);
	health.came();
	first(true);
	expect(health.slow).toBe(false);

	const ends = Array.from({ length: 6 }, () => load());
	for (const end of ends.slice(1)) {
		vi.advanceTimersByTime(4000);
		health.came();
		end(true);
		expect(health.slow).toBe(false);
	}
	vi.advanceTimersByTime(20_000);
	expect(health.slow).toBe(false);
	for (let i = 0; i < 3; i++) load();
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
	health.came();
	expect(health.answers).toBe(true);
	vi.advanceTimersByTime(10);
	health.checked(new ApiError('route-down'), false);
	expect([health.answers, health.searchError?.kind]).toEqual([false, 'route-down']);
	health.forget();
	health.checked(new ApiError('offline'), false);
	expect(health.answers).toBe(null);
});

test('slow is remembered when the screen is left, until a picture comes', () => {
	const end = load();
	vi.advanceTimersByTime(9000);
	end(false);
	expect([health.slow, health.late]).toEqual([false, true]);
	health.came();
	expect(health.late).toBe(false);
});

test('after an error the instance is left alone for as long as the error says', () => {
	health.searching()(new ApiError('refused', 502, 5000));
	expect([health.restMs(), health.tooMany]).toEqual([5000, false]);
	vi.advanceTimersByTime(5000);
	expect(health.restMs()).toBe(0);
	health.searching()(new ApiError('refused', 429, 60_000));
	vi.advanceTimersByTime(59_000);
	expect([health.restMs(), health.tooMany]).toEqual([1000, true]);
	vi.advanceTimersByTime(1000);
	expect([health.restMs(), health.tooMany]).toEqual([0, false]);
	health.searching()(new ApiError('refused', 429, 60_000));
	vi.advanceTimersByTime(10);
	health.searching()(null);
	expect([health.restMs(), health.tooMany]).toEqual([0, false]);
});
