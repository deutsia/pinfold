import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fitInside, limit, zoomAt } from '../../src/lib/pin/zoom.ts';
import { zoomer } from '../../src/lib/pin/zoomer.svelte.ts';

const area = { w: 400, h: 800 };
const fit = { w: 400, h: 600 };
const closed = vi.fn();
const tapped = vi.fn();
let still = true;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
	vi.stubGlobal('requestAnimationFrame', (run: (now: number) => void) => setTimeout(() => run(performance.now()), 16));
	vi.stubGlobal('cancelAnimationFrame', clearTimeout);
	still = true;
	vi.stubGlobal('document', { documentElement: { dataset: { get motion() { return still ? 'reduced' : ''; } } } });
	closed.mockClear();
	tapped.mockClear();
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const make = (count = 3, start = 0) =>
	zoomer({ count: () => count, start, fit: () => fit, area: () => area, onclose: closed, ontap: tapped });
type Z = ReturnType<typeof make>;
let clock = 0;
function drag(z: Z, from: [number, number], to: [number, number], ms = 400) {
	clock += 1000;
	z.down(1, { x: from[0], y: from[1] }, clock);
	for (let i = 1; i <= 10; i++) {
		z.move(1, { x: from[0] + ((to[0] - from[0]) * i) / 10, y: from[1] + ((to[1] - from[1]) * i) / 10 }, clock + (ms * i) / 10);
	}
	clock += ms;
	// Held still before letting go when slow, so that only the distance counts.
	z.up(1, ms > 300 ? (z.move(1, { x: to[0], y: to[1] }, clock + 150), clock + 150) : clock);
}
function tap(z: Z, x: number, y: number, gap = 100) {
	clock += gap;
	z.down(1, { x, y }, clock);
	clock += 30;
	z.up(1, clock);
}

test('fitting, edges and zooming around a point', () => {
	expect(fitInside(1.5, area)).toEqual({ w: 400, h: 600 });
	expect(fitInside(4, area)).toEqual({ w: 200, h: 800 });
	expect(limit({ s: 9, x: 1e5, y: -1e5 }, fit, area)).toEqual({ s: 5, x: 800, y: -1100 });
	// At 1.2 the picture is still lower than the screen: no way up or down.
	expect(limit({ s: 1.2, x: 99, y: 99 }, fit, area)).toEqual({ s: 1.2, x: 40, y: 0 });
	const v = zoomAt({ s: 1, x: 0, y: 0 }, 2, { x: 50, y: -20 });
	// The point of the picture under the finger is still under it.
	expect([(50 - v.x) / v.s, (-20 - v.y) / v.s]).toEqual([50, -20]);
});

test('pinch: around the fingers, never above 5 and back to 1 below it', () => {
	const z = make();
	z.down(1, { x: 50, y: 0 }, 0);
	z.down(2, { x: 150, y: 0 }, 5);
	z.move(1, { x: 0, y: 0 }, 20);
	z.move(2, { x: 200, y: 0 }, 30);
	expect(z.view).toEqual({ s: 2, x: -100, y: 0 });
	z.move(2, { x: 3000, y: 0 }, 40);
	expect(z.view.s).toBe(5);
	z.up(2, 50);
	z.up(1, 60);
	expect(z.view.s).toBe(5);

	const y = make();
	y.down(1, { x: -100, y: 0 }, 0);
	y.down(2, { x: 100, y: 0 }, 0);
	y.move(1, { x: -10, y: 0 }, 10);
	expect(y.view.s).toBeLessThan(1);
	y.up(1, 20);
	y.up(2, 30);
	expect(y.view).toEqual({ s: 1, x: 0, y: 0 });
});

test('two taps zoom to 2.5 at that point and back; one tap is reported after the wait', () => {
	const z = make();
	tap(z, 100, 0);
	tap(z, 104, 2);
	expect(z.view).toEqual({ s: 2.5, x: -156, y: 0 - 2 * 1.5 });
	vi.advanceTimersByTime(1000);
	expect(tapped).not.toHaveBeenCalled();
	tap(z, 100, 0, 2000);
	tap(z, 100, 0);
	expect(z.view.s).toBe(1);
	tap(z, 0, 0, 2000);
	expect(tapped).not.toHaveBeenCalled();
	vi.advanceTimersByTime(300);
	expect(tapped).toHaveBeenCalledTimes(1);
});

test('dragging a zoomed picture stops at its edges and does not change the picture', () => {
	const z = make();
	z.zoomBy(2);
	drag(z, [0, 0], [900, 900]);
	expect(z.view).toEqual({ s: 2, x: 200, y: 200 });
	expect([z.at, z.shift, z.drop]).toEqual([0, 0, 0]);
	expect(closed).not.toHaveBeenCalled();
});

test('swiping changes the picture when it goes far or fast enough, and stops at both ends', () => {
	const z = make(2);
	drag(z, [100, 0], [60, 0]);
	expect([z.at, z.shift]).toEqual([0, 0]);
	drag(z, [150, 0], [-50, 0]);
	expect([z.at, z.shift]).toEqual([1, 0]);
	drag(z, [150, 0], [-150, 0]);
	expect(z.at).toBe(1);
	drag(z, [0, 0], [60, 0], 80);
	expect(z.at).toBe(0);
	drag(z, [0, 0], [300, 0]);
	expect(z.at).toBe(0);
});

test('a zoomed picture is back at its size when the next one is shown', () => {
	const z = make(2);
	z.zoomBy(3);
	z.go(1);
	expect([z.at, z.view.s]).toEqual([1, 1]);
});

test('pulling down closes only far or fast enough; the picture follows the finger', () => {
	const z = make(1);
	z.down(1, { x: 0, y: 0 }, 0);
	z.move(1, { x: 0, y: 20 }, 50);
	z.move(1, { x: 0, y: 60 }, 100);
	expect(z.drop).toBe(60);
	z.move(1, { x: 0, y: 60 }, 400);
	z.up(1, 400);
	expect(z.drop).toBe(0);
	expect(closed).not.toHaveBeenCalled();
	drag(z, [0, 0], [0, 200]);
	expect(closed).toHaveBeenCalledTimes(1);
	const up = make(1);
	drag(up, [0, 0], [0, -300]);
	expect(closed).toHaveBeenCalledTimes(1);
});

test('a gesture the system takes away changes nothing', () => {
	const z = make(2);
	z.down(1, { x: 0, y: 0 }, 0);
	z.move(1, { x: -300, y: 0 }, 50);
	z.cancel(1, 60);
	expect([z.at, z.shift]).toEqual([0, 0]);
});

test('with movement: it takes time, and a finger ends it at once in the final place', () => {
	still = false;
	vi.stubGlobal('matchMedia', () => ({ matches: false }));
	const z = make(3);
	z.go(1);
	vi.advanceTimersByTime(100);
	expect(z.at).toBe(0);
	expect(z.shift).toBeLessThan(0);
	expect(z.moving).toBe(true);
	z.down(1, { x: 0, y: 0 }, 5000);
	expect([z.at, z.shift, z.moving]).toEqual([1, 0, false]);
	z.dispose();
});

test('a second step while the first one still slides goes on from there, also at the last picture', () => {
	still = false;
	vi.stubGlobal('matchMedia', () => ({ matches: false }));
	const z = make(3);
	z.go(1);
	vi.advanceTimersByTime(100);
	z.go(1);
	vi.advanceTimersByTime(1000);
	expect([z.at, z.shift, z.moving]).toEqual([2, 0, false]);
	z.go(1);
	vi.advanceTimersByTime(1000);
	expect([z.at, z.shift]).toEqual([2, 0]);
	z.go(-1);
	vi.advanceTimersByTime(100);
	// What a button for the picture does first.
	z.settle();
	expect([z.at, z.shift, z.moving]).toEqual([1, 0, false]);
	z.dispose();
});
