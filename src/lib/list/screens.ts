export interface Snapshot<T> { items: T[]; cursor: string | null; scrollTop: number; topId: string | null }

/** Each picture in a row of similar ones keeps a list of its own, and the way back can be long. */
const KEEP = 40;
const screens = new Map<string, Snapshot<unknown>>();

/** key = history entry key. The most recently used ones are kept, in memory only. */
export function saveScreen(key: string, s: Snapshot<unknown>): void {
	screens.delete(key);
	screens.set(key, s);
	for (const old of screens.keys()) {
		if (screens.size <= KEEP) break;
		screens.delete(old);
	}
}

export function loadScreen<T>(key: string): Snapshot<T> | null {
	const s = screens.get(key);
	if (!s) return null;
	screens.delete(key);
	screens.set(key, s);
	return s as Snapshot<T>;
}

const others = new Set<() => void>();
/** For screens that keep more than a list: `run` is called with each clearScreens(). */
export const alsoClear = (run: () => void) => void others.add(run);

/** For "Erase everything" and when an instance is turned on or off. */
export function clearScreens(): void {
	screens.clear();
	for (const run of others) run();
}
