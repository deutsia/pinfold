import { untrack } from 'svelte';

type Close = () => void;

let layers = $state.raw<{ close: Close }[]>([]);

/** Open layers (sheet, viewer), innermost last. The back button closes the last one. */
export const overlay = {
	get depth() {
		return layers.length;
	},
	/** The returned function takes the layer off without calling `close`, for when it closed by itself. */
	push(close: Close): () => void {
		const layer = { close };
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
