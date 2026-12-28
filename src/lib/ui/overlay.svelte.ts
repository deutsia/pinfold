import { untrack } from 'svelte';

type Close = () => void;

let layers = $state.raw<{ close: Close; covers: boolean }[]>([]);

/** What the back button ends first, innermost last: layers (sheet, viewer) and modes such as selecting. The back button closes the last one. */
export const overlay = {
	get depth() {
		return layers.length;
	},
	/** A sheet or the viewer lies over the page and its bar at the bottom. */
	get covered() {
		return layers.some((l) => l.covers);
	},
	/** The returned function takes the layer off without calling `close`, for when it closed by itself. */
	push(close: Close, covers = false): () => void {
		const layer = { close, covers };
		// Called from effects, which must not depend on the stack they change.
		layers = [...untrack(() => layers), layer];
		return () => {
			layers = untrack(() => layers).filter((l) => l !== layer);
		};
	},
	/** Closes the innermost layer. False when none is open. */
	pop(): boolean {
		const top = layers[layers.length - 1];
		if (!top) return false;
		layers = layers.slice(0, -1);
		top.close();
		return true;
	}
};
