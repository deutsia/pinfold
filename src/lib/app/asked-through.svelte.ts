import { instanceOf } from '../instance.ts';
import { app } from './app.svelte.ts';

/**
 * Remembers which screens were opened while an instance was on: searches, boards, people and pictures. When it is off by
 * the time the user comes back to one of them, Pinterest must not hear of it before a tap.
 */

// See moves.svelte.ts. The state of a history slot is still there after the page was loaded again.
interface Slot { key: string; getState(): unknown }
interface Slots { currentEntry: Slot; updateCurrentEntry(o: { state: unknown }): void }
const slots = () => (window as unknown as { navigation?: Slots }).navigation;
const MARK = 'through-instance';
const marked = () => slots()?.currentEntry.getState() === MARK;

/** Read before SvelteKit starts, which empties the first slot. */
const start = { slot: slots()?.currentEntry.key, marked: marked() };

/** By screenKey(). True: only an instance was asked. False: Pinterest was, or may be. */
let screens = $state.raw<ReadonlyMap<string, boolean>>(new Map());
const set = (key: string, through: boolean) => void (screens = new Map(screens).set(key, through));

const through = (key: string): boolean => screens.get(key) ?? (marked() || (start.marked && slots()?.currentEntry.key === start.slot));

/** Nothing may be asked for on this screen before the user taps. */
export const waits = (key: string): boolean => app.route?.config?.mode === 'direct' && through(key);

/** Call it in an effect while the screen is shown. The first one who is asked counts. */
export function noteWhoIsAsked(key: string): void {
	const config = app.route?.config;
	if (!config) return;
	if (!screens.has(key)) set(key, through(key) || instanceOf(config) !== null);
	// Also after the address of the screen was replaced, which empties the slot.
	slots()?.updateCurrentEntry({ state: through(key) ? MARK : null });
}

/** The user said yes to Pinterest on this screen. The result takes that back. */
export function mayAskPinterest(key: string): () => void {
	const before = through(key);
	set(key, false);
	return () => set(key, before);
}
