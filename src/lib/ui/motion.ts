import type { TransitionConfig } from 'svelte/transition';
import { reducedMotion } from './theme.ts';

/** The two curves of the app as functions, for Svelte transitions. */
function bezier(x1: number, y1: number, x2: number, y2: number) {
	const at = (t: number, a: number, b: number) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3;
	return (x: number) => {
		if (x <= 0 || x >= 1) return x <= 0 ? 0 : 1;
		let lo = 0;
		let hi = 1;
		for (let i = 0; i < 20; i++) {
			const mid = (lo + hi) / 2;
			if (at(mid, x1, x2) < x) lo = mid;
			else hi = mid;
		}
		return at((lo + hi) / 2, y1, y2);
	};
}
export const easeOut = bezier(0.2, 0.8, 0.2, 1);
export const easeIn = bezier(0.3, 0, 0.8, 0.4);

/** Moves up from the bottom edge. With reduced motion it fades. */
export function rise(_node: Element, { duration, leaving = false }: { duration: number; leaving?: boolean }): TransitionConfig {
	if (reducedMotion()) return { duration: 100, css: (t) => `opacity:${t}` };
	return {
		duration,
		// When leaving, t runs from 1 to 0, so the curve has to be turned round.
		easing: leaving ? (t) => 1 - easeIn(1 - t) : easeOut,
		css: (_t, u) => `transform:translateY(${u * 100}%)`
	};
}

export function dim(_node: Element, { duration }: { duration: number }): TransitionConfig {
	return { duration: reducedMotion() ? 100 : duration, css: (t) => `opacity:${t}` };
}
