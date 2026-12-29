import type { Size } from '../list/layout.ts';
import { easeOut } from '../ui/motion.ts';
import { reducedMotion } from '../ui/theme.ts';
import { limit, MAX_ZOOM, REST, TAP_ZOOM, zoomAt, type Point, type View } from './zoom.ts';

const SLOP = 8;
const TWO_TAPS_MS = 280;
const TWO_TAPS_APART = 48;
const LONG_PRESS_MS = 400;
/** Between two pictures while they are swiped. */
export const GAP = 16;

export interface ZoomerOptions {
	count: () => number;
	start: number;
	/** Size of a picture at zoom 1. */
	fit: (index: number) => Size;
	area: () => Size;
	/** The next picture is on the left. */
	rtl?: () => boolean;
	onclose: () => void;
	/** One tap, once it is clear that no second one follows. */
	ontap: () => void;
}
type Mode = 'none' | 'wait' | 'pan' | 'page' | 'close' | 'pinch';

/** The gestures of the viewer. Points are measured from the middle of the screen, times in milliseconds. */
export function zoomer(o: ZoomerOptions) {
	let at = $state(o.start);
	let view = $state.raw<View>(REST);
	/** How far the row of pictures is moved while swiping. */
	let shift = $state(0);
	/** How far the picture is pulled down. */
	let drop = $state(0);
	let busy = $state(false);

	const fingers = new Map<number, Point>();
	let mode: Mode = 'none';
	let began: Point & { t: number } = { x: 0, y: 0, t: 0 };
	let base: View = REST;
	let spread = 1;
	let trail: (Point & { t: number })[] = [];
	let lastTap: (Point & { t: number }) | null = null;
	let tapTimer: ReturnType<typeof setTimeout> | undefined;
	let frame = 0;
	let finish: (() => void) | null = null;

	const way = () => (o.rtl?.() ? -1 : 1);
	const held = (v: View) => limit(v, o.fit(at), o.area());

	/** Runs to the end at once when a finger comes down or movement is unwanted. */
	function animate(ms: number, step: (part: number) => void, done = () => {}) {
		finish?.();
		const end = () => {
			cancelAnimationFrame(frame);
			finish = null;
			busy = false;
			step(1);
			done();
		};
		if (reducedMotion()) return end();
		finish = end;
		busy = true;
		let from = 0;
		const tick = (now: number) => {
			from ||= now;
			const part = (now - from) / ms;
			if (part >= 1) return end();
			step(easeOut(part));
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
	}

	function moveTo(target: View, ms = 220) {
		const a = view;
		if (a.s === target.s && a.x === target.x && a.y === target.y) return;
		const mix = (p: number, q: number, t: number) => p + (q - p) * t;
		animate(ms, (t) => (view = t === 1 ? target : { s: mix(a.s, target.s, t), x: mix(a.x, target.x, t), y: mix(a.y, target.y, t) }));
	}

	function go(step: number) {
		// A quick second tap goes on from where the first one leads.
		finish?.();
		const next = at + step;
		const from = shift;
		if (next < 0 || next >= o.count()) return animate(200, (t) => (shift = from * (1 - t)));
		const to = -step * way() * (o.area().w + GAP);
		animate(260, (t) => (shift = from + (to - from) * t), () => {
			at = next;
			shift = 0;
			view = REST;
		});
	}

	function speed(): Point {
		const last = trail.at(-1);
		const first = trail.find((p) => last && last.t - p.t <= 100);
		if (!first || !last || last.t - first.t < 10) return { x: 0, y: 0 };
		return { x: (last.x - first.x) / (last.t - first.t), y: (last.y - first.y) / (last.t - first.t) };
	}

	function startPinch() {
		const [a, b] = [...fingers.values()];
		mode = 'pinch';
		shift = 0;
		drop = 0;
		base = view;
		began = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, t: 0 };
		spread = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
	}

	function tapped(p: Point, t: number) {
		clearTimeout(tapTimer);
		if (lastTap && t - lastTap.t <= TWO_TAPS_MS && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) <= TWO_TAPS_APART) {
			lastTap = null;
			moveTo(view.s > 1.01 ? REST : held(zoomAt(view, TAP_ZOOM, p)));
			return;
		}
		lastTap = { ...p, t };
		tapTimer = setTimeout(o.ontap, TWO_TAPS_MS);
	}

	function lift(id: number, t: number, cancelled: boolean) {
		const p = fingers.get(id);
		if (!p || !fingers.delete(id)) return;
		if (mode === 'pinch') {
			const rest = [...fingers.values()][0];
			if (rest) {
				// The finger that stays goes on moving the picture.
				mode = 'pan';
				base = view;
				began = { ...rest, t };
				trail = [];
				return;
			}
		}
		const was = mode;
		mode = 'none';
		const v = cancelled ? { x: 0, y: 0 } : speed();
		if (was === 'wait') {
			if (!cancelled && t - began.t < LONG_PRESS_MS) tapped(p, t);
		} else if (was === 'pan' || was === 'pinch') {
			// A light throw: the picture runs on for a moment and stops at its edges.
			moveTo(held({ s: view.s, x: view.x + v.x * 140, y: view.y + v.y * 140 }), 320);
		} else if (was === 'page') {
			const far = Math.abs(shift) > o.area().w * 0.25 || Math.abs(v.x) > 0.4;
			go(!cancelled && far && v.x * shift >= 0 ? -Math.sign(shift) * way() : 0);
		} else if (was === 'close') {
			if (!cancelled && drop > 0 && (drop > o.area().h * 0.15 || v.y > 0.6)) return o.onclose();
			const from = drop;
			animate(200, (part) => (drop = from * (1 - part)));
		}
	}

	return {
		get at() { return at; },
		get view() { return view; },
		get shift() { return shift; },
		get drop() { return drop; },
		/** True while something moves, so that the browser can prepare for it. */
		get moving() { return busy; },

		down(id: number, p: Point, t: number) {
			finish?.();
			if (fingers.size >= 2) return;
			fingers.set(id, p);
			if (fingers.size === 2) {
				clearTimeout(tapTimer);
				lastTap = null;
				return startPinch();
			}
			mode = 'wait';
			base = view;
			began = { ...p, t };
			trail = [{ ...p, t }];
		},
		move(id: number, p: Point, t: number) {
			if (!fingers.has(id)) return;
			fingers.set(id, p);
			if (mode === 'pinch') {
				const [a, b] = [...fingers.values()];
				const s = Math.min(MAX_ZOOM, Math.max(0.7, (base.s * Math.hypot(a.x - b.x, a.y - b.y)) / spread));
				view = zoomAt(base, s, began, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
				return;
			}
			trail = [...trail.filter((q) => t - q.t <= 100), { ...p, t }];
			const dx = p.x - began.x;
			const dy = p.y - began.y;
			if (mode === 'wait') {
				if (Math.hypot(dx, dy) < SLOP) return;
				mode = view.s > 1.01 ? 'pan' : Math.abs(dx) > Math.abs(dy) ? (o.count() > 1 ? 'page' : 'none') : 'close';
			}
			if (mode === 'pan') view = held({ s: base.s, x: base.x + dx, y: base.y + dy });
			else if (mode === 'page') {
				const back = dx * way() > 0;
				const nothing = back ? at === 0 : at === o.count() - 1;
				shift = nothing ? dx / 3 : dx;
			} else if (mode === 'close') drop = Math.max(0, dy);
		},
		up: (id: number, t: number) => lift(id, t, false),
		cancel: (id: number, t: number) => lift(id, t, true),

		go,
		/** For buttons and keys: around the middle. */
		zoomBy(factor: number) {
			finish?.();
			const s = Math.min(MAX_ZOOM, Math.max(1, view.s * factor));
			moveTo(held(zoomAt(view, s, { x: 0, y: 0 })));
		},
		nudge(x: number, y: number) {
			finish?.();
			moveTo(held({ s: view.s, x: view.x + x, y: view.y + y }), 160);
		},
		/** After the screen was turned, and before something is done with the picture: one that is still sliding in counts. */
		settle() {
			finish?.();
			view = held(view);
		},
		dispose() {
			clearTimeout(tapTimer);
			cancelAnimationFrame(frame);
			finish = null;
		}
	};
}
export type Zoomer = ReturnType<typeof zoomer>;
