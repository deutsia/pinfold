export interface Size { w: number; h: number }
export interface Box { x: number; y: number; w: number; h: number }
export interface LayoutOptions {
	width: number; cols: number; gap: number; margin?: number;
	/** How many items each group has, in list order. Every group starts below the one before it. */
	groups?: readonly number[];
	/** Room above each group for its name. */
	head?: number;
}
export interface Layout {
	boxes: Box[];
	/** next free y of each column */
	heights: number[];
	/** no box is taller than this */
	maxH: number;
	height: number;
	/** where the name of each group stands */
	starts: number[];
}

export const MIN_RATIO = 0.6;
export const MAX_RATIO = 2.1;
export const DEFAULT_RATIO = 1.25;

export function tileRatio({ w, h }: Size): number {
	const ratio = w > 0 && h > 0 ? h / w : DEFAULT_RATIO;
	return Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratio));
}

/**
 * Each item goes to the shortest column, in list order. Heights and gaps are whole pixels, so tops never go up.
 * With `prev` (the layout of the first items, same options, no groups) only the new items are placed and `prev` stays valid.
 */
export function layout(items: readonly Size[], { width, cols, gap, margin = 0, groups = [], head = 0 }: LayoutOptions, prev?: Layout): Layout {
	const w = Math.max(0, (width - 2 * margin - gap * (cols - 1)) / cols);
	const heights = prev ? [...prev.heights] : Array<number>(cols).fill(0);
	const boxes = prev ? [...prev.boxes] : [];
	const starts: number[] = [];
	let next = groups.length > 0 ? 0 : Infinity;
	for (let i = boxes.length; i < items.length; i++) {
		if (i === next) {
			const y = i === 0 ? 0 : Math.max(...heights) + gap;
			next += groups[starts.length] ?? Infinity;
			starts.push(y);
			heights.fill(y + head);
		}
		let c = 0;
		for (let k = 1; k < cols; k++) if (heights[k] < heights[c]) c = k;
		const h = Math.round(w * tileRatio(items[i]));
		boxes.push({ x: margin + c * (w + gap), y: heights[c], w, h });
		heights[c] += h + gap;
	}
	return { boxes, heights, maxH: Math.round(w * MAX_RATIO), height: Math.max(0, Math.max(...heights) - gap), starts };
}

/** Indices of the boxes that touch the band from top to bottom, ascending. */
export function visible({ boxes, maxH }: Layout, top: number, bottom: number): number[] {
	let lo = 0;
	let hi = boxes.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (boxes[mid].y < top - maxH) lo = mid + 1;
		else hi = mid;
	}
	const out: number[] = [];
	for (let i = lo; i < boxes.length && boxes[i].y <= bottom; i++) {
		if (boxes[i].y + boxes[i].h >= top) out.push(i);
	}
	return out;
}

/** What to keep in the page: up to one screen above and below, less when tiles are so small that it would be many. */
export function mounted(l: Layout, top: number, height: number, limit = 40): number[] {
	let out: number[] = [];
	for (const extra of [1, 0.75, 0.5, 0.25, 0]) {
		out = visible(l, top - extra * height, top + (1 + extra) * height);
		if (out.length <= limit) break;
	}
	return out;
}

export function columnCount(width: number, size: 'small' | 'normal' | 'large', fontScale = 1): number {
	const base = width >= 840 ? 4 : width >= 600 ? 3 : 2;
	const cols = base + { small: 1, normal: 0, large: -1 }[size];
	return width < 600 && fontScale >= 1.6 ? Math.min(2, cols) : cols;
}
