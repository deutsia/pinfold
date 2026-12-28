import { reducedMotion } from './theme.ts';

/** This far down, or this fast, and it closes. */
const FAR = 110;
const FAST = 0.6;
const SLOP = 8;

/**
 * Lets a sheet follow the finger downwards, and closes it when it was pulled far or flicked. `content`, or on a low
 * screen the whole sheet, scrolls by itself; it is only pulled along when it stands at its top.
 */
export function pullDown(content: () => HTMLElement | undefined, close: () => void) {
	return (sheet: HTMLElement) => {
		let startX = 0;
		let startY = 0;
		let lastY = 0;
		let lastTime = 0;
		let speed = 0;
		/** Not known yet, the sheet's, or the content's own. */
		let mine: boolean | null = false;

		const place = (y: number) => (sheet.style.translate = `0 ${Math.max(0, y)}px`);
		const start = (e: TouchEvent) => {
			const { clientX, clientY } = e.touches[0];
			[startX, startY, lastY, lastTime, speed] = [clientX, clientY, clientY, e.timeStamp, 0];
			const target = e.target as Element;
			// What scrolls inside the content, such as a long address, keeps its own movement.
			let still = true;
			for (let el: Element | null = target; el && el !== sheet; el = el.parentElement) if (el.scrollTop > 0) still = false;
			mine = e.touches.length === 1 && still && !/^(?:INPUT|TEXTAREA)$/.test(target.tagName) ? null : false;
			sheet.style.transition = '';
		};
		const move = (e: TouchEvent) => {
			if (mine === false) return;
			const { clientX, clientY } = e.touches[0];
			const [dx, dy] = [clientX - startX, clientY - startY];
			if (mine === null) {
				if (Math.hypot(dx, dy) < SLOP) return;
				mine = dy > Math.abs(dx) && Math.max(content()?.scrollTop ?? 0, sheet.scrollTop) <= 0;
				if (!mine) return;
				startY = clientY;
			}
			if (e.cancelable) e.preventDefault();
			speed = (clientY - lastY) / Math.max(1, e.timeStamp - lastTime);
			[lastY, lastTime] = [clientY, e.timeStamp];
			place(clientY - startY);
		};
		const end = (e: TouchEvent) => {
			if (mine !== true) return;
			mine = false;
			const far = lastY - startY;
			// A finger that rested before it was lifted did not flick.
			const flicked = speed > FAST && e.timeStamp - lastTime < 80;
			if (e.type === 'touchend' && (far > FAR || (far > 24 && flicked))) return close();
			if (!reducedMotion()) sheet.style.transition = 'translate 160ms var(--ease-out)';
			place(0);
		};
		sheet.addEventListener('touchstart', start, { passive: true });
		sheet.addEventListener('touchmove', move, { passive: false });
		sheet.addEventListener('touchend', end);
		sheet.addEventListener('touchcancel', end);
		return () => {
			sheet.removeEventListener('touchstart', start);
			sheet.removeEventListener('touchmove', move);
			sheet.removeEventListener('touchend', end);
			sheet.removeEventListener('touchcancel', end);
		};
	};
}
