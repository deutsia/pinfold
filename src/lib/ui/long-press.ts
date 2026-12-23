import { haptic } from './haptic.ts';

const HOLD_MS = 450;
const SLOP = 10;

/**
 * Lifting the finger can end in a click on whatever has opened under it, such as the sheet or its veil.
 * Swallows that one click, wherever it lands.
 */
function swallowClick() {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const lifted = () => {
		clearTimeout(timer);
		timer = setTimeout(end, 350);
	};
	const end = () => {
		clearTimeout(timer);
		removeEventListener('click', click, true);
		removeEventListener('pointerup', lifted, true);
		removeEventListener('pointercancel', lifted, true);
		removeEventListener('pointerdown', end, true);
	};
	const click = (e: MouseEvent) => {
		// Keyboard and screen reader clicks have detail 0 and never follow a press.
		if (e.detail === 0) return;
		e.preventDefault();
		e.stopImmediatePropagation();
		end();
	};
	addEventListener('click', click, true);
	addEventListener('pointerup', lifted, true);
	addEventListener('pointercancel', lifted, true);
	addEventListener('pointerdown', end, true);
}

/** Calls `open` on a long press or the context menu. The click that may follow does nothing. */
export function longPress(open: () => void) {
	return (node: HTMLElement) => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		let x = 0;
		let y = 0;
		let pressed = false;
		let firedAt = -Infinity;

		const stop = () => clearTimeout(timer);
		const release = () => {
			stop();
			pressed = false;
		};
		const fire = () => {
			stop();
			// The system's own long press reports a context menu shortly after ours.
			if (performance.now() - firedAt < 1000) return;
			if (pressed) {
				firedAt = performance.now();
				swallowClick();
				haptic('medium');
			}
			open();
		};
		const handlers: Partial<{ [K in keyof HTMLElementEventMap]: (e: HTMLElementEventMap[K]) => void }> = {
			pointerdown(e) {
				stop();
				pressed = e.isPrimary && e.button === 0;
				if (!pressed) return;
				[x, y] = [e.clientX, e.clientY];
				timer = setTimeout(fire, HOLD_MS);
			},
			pointermove(e) {
				if (Math.hypot(e.clientX - x, e.clientY - y) > SLOP) stop();
			},
			pointerup: release,
			pointercancel: release,
			pointerleave: stop,
			contextmenu(e) {
				e.preventDefault();
				fire();
			}
		};
		for (const [type, h] of Object.entries(handlers)) node.addEventListener(type, h as EventListener);
		return () => {
			stop();
			for (const [type, h] of Object.entries(handlers)) node.removeEventListener(type, h as EventListener);
		};
	};
}
