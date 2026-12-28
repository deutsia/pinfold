import { expect, test } from 'vitest';
import { columnCount, layout, mounted, tileRatio, visible, type Layout, type Size } from '../../src/lib/list/layout.ts';

let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const N = 5000;
const items: Size[] = Array.from({ length: N }, () => ({ w: 736, h: 736 * (0.5 + random() * 2) }));
const options = { width: 360, cols: 2, gap: 8, margin: 8 };
const full = layout(items, options);

test('adding pages moves nothing and gives the same as laying out everything at once', () => {
	let l = layout(items.slice(0, 25), options);
	const first = structuredClone(l);
	const before = l;
	for (let n = 50; n <= N; n += 25) l = layout(items.slice(0, n), options, l);
	expect(l.boxes.slice(0, 25)).toEqual(first.boxes);
	expect(l).toEqual(full);
	expect(before).toEqual(first);
});

test.each([[360, 2], [411.4, 2], [600, 3], [1000, 4], [360, 1]])('%d dp in %d columns: tops never go up, columns never overlap', (width, cols) => {
	const l = layout(items, { ...options, width, cols });
	const bottoms = new Map<number, number>();
	l.boxes.forEach((b, i) => {
		if (i > 0) expect(b.y).toBeGreaterThanOrEqual(l.boxes[i - 1].y);
		expect(b.y).toBe(bottoms.has(b.x) ? bottoms.get(b.x)! + 8 : 0);
		expect(b.x + b.w).toBeLessThanOrEqual(width - 8 + 0.001);
		bottoms.set(b.x, b.y + b.h);
	});
	expect(l.height).toBe(Math.max(...bottoms.values()));
});

test('the visible window agrees with a check of every box, and stays small', () => {
	let most = 0;
	for (let y = 0; y < full.height; y += 997) {
		const found = visible(full, y - 780, y + 1560);
		const all = full.boxes.flatMap((b, i) => (b.y <= y + 1560 && b.y + b.h >= y - 780 ? [i] : []));
		expect(found).toEqual(all);
		most = Math.max(most, found.length);
	}
	expect(most).toBeLessThanOrEqual(26);
});

test('at most 40 tiles are mounted, also with small wide ones, and what is on the screen is always there', () => {
	const wide = layout(items.map(() => ({ w: 736, h: 300 })), { ...options, cols: 3 });
	for (const l of [full, wide] satisfies Layout[]) {
		for (let y = 0; y < l.height; y += 1501) {
			const m = mounted(l, y, 780);
			expect(m.length).toBeLessThanOrEqual(40);
			expect(m).toEqual(expect.arrayContaining(visible(l, y, y + 780)));
		}
	}
});

test('a page of 25 on top of 5,000 is placed quickly', () => {
	const more = [...items, ...items.slice(0, 25)];
	const start = performance.now();
	for (let i = 0; i < 20; i++) layout(more, options, full);
	expect((performance.now() - start) / 20).toBeLessThan(10);
});

test('odd input: no items, unknown sizes, extreme shapes', () => {
	expect(layout([], options)).toMatchObject({ boxes: [], height: 0 });
	expect(visible(layout([], options), 0, 100)).toEqual([]);
	expect(tileRatio({ w: 0, h: 0 })).toBe(1.25);
	expect(tileRatio({ w: NaN, h: 5 })).toBe(1.25);
	expect(tileRatio({ w: 100, h: 1000 })).toBe(2.1);
	expect(tileRatio({ w: 1000, h: 100 })).toBe(0.6);
});

test('columns by width, by choice and by text size', () => {
	expect([360, 599, 600, 839, 840].map((w) => columnCount(w, 'normal'))).toEqual([2, 2, 3, 3, 4]);
	expect([360, 700, 900].map((w) => columnCount(w, 'large'))).toEqual([1, 2, 3]);
	expect([360, 700, 900].map((w) => columnCount(w, 'small'))).toEqual([3, 4, 5]);
	expect(columnCount(360, 'small', 1.6)).toBe(2);
	expect(columnCount(360, 'large', 2)).toBe(1);
	expect(columnCount(700, 'small', 2)).toBe(4);
});

test('groups: each starts below the one before it, with room for its name, and the window still finds every box', () => {
	const groups = [3, 1, 2000, N - 2004];
	const l = layout(items, { ...options, groups, head: 40 });
	expect(l.starts).toHaveLength(4);
	let from = 0;
	groups.forEach((count, g) => {
		const boxes = l.boxes.slice(from, from + count);
		expect(Math.min(...boxes.map((b) => b.y))).toBe(l.starts[g] + 40);
		expect(Math.max(...boxes.map((b) => b.y + b.h))).toBeLessThan(l.starts[g + 1] ?? Infinity);
		// Inside a group the pictures stand as they would alone.
		const alone = layout(items.slice(from, from + count), options);
		expect(boxes.map((b) => b.y - l.starts[g] - 40)).toEqual(alone.boxes.map((b) => b.y));
		from += count;
	});
	l.boxes.forEach((b, i) => i > 0 && expect(b.y).toBeGreaterThanOrEqual(l.boxes[i - 1].y));
	for (let y = 0; y < l.height; y += 9973) {
		expect(visible(l, y, y + 780)).toEqual(l.boxes.flatMap((b, i) => (b.y <= y + 780 && b.y + b.h >= y ? [i] : [])));
	}
});
