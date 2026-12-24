import { onNavigate } from '$app/navigation';
import { changed, transition } from '../ui/hero.svelte.ts';
import { place } from './moves.svelte.ts';

const pinOf = (path: string) => (path.startsWith('/pin/') ? decodeURIComponent(path.slice('/pin/'.length)) : null);

/** Moves between screens. The bar at the bottom switches without one. Call it once while the layout is created. */
export function followTransitions(): void {
	onNavigate(({ from, to, complete }) => {
		const [a, b] = [from?.url.pathname, to?.url.pathname];
		if (!a || !b || a === b || place.switching) return changed();
		const next = pinOf(b);
		// Forwards the picture is in the list that is left. Backwards it is on the page that is left.
		const shown = next !== null && document.querySelector(`[data-pin="${CSS.escape(next)}"]`) ? next : pinOf(a);
		return new Promise((go) => {
			void transition(shown, async () => {
				go();
				await complete.catch(() => {});
			});
		});
	});
}
