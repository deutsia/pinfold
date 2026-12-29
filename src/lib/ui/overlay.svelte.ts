type Close = () => void;

interface Layer { close: Close; covers: boolean }

/** The real stack. The cleanup of an effect would read the state below as it was before the update, and lose a new layer. */
let stack: Layer[] = [];
/** The same for the screens to follow. */
let layers = $state.raw(stack);
const set = (now: Layer[]) => (layers = stack = now);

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
		set([...stack, layer]);
		return () => void set(stack.filter((l) => l !== layer));
	},
	/** Closes what lies over the page. Modes of the screen below stay. */
	uncover(): void {
		const over = stack.filter((l) => l.covers).reverse();
		set(stack.filter((l) => !l.covers));
		for (const l of over) l.close();
	},
	/** Closes the innermost layer. False when none is open. */
	pop(): boolean {
		const top = stack.at(-1);
		if (!top) return false;
		set(stack.slice(0, -1));
		top.close();
		return true;
	}
};
