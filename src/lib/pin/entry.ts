const keys = new Map<number, string>();
let count = 0;

/** SvelteKit numbers the entries of the history in their state. */
const entryNumber = () => Number((history.state as Record<string, unknown> | null)?.['sveltekit:history'] ?? 0);

/** Names the history entry on the screen: the old name after going back, a new one for a page that was just opened. */
export function screenKey(cameBack: boolean): string {
	const at = entryNumber();
	const key = (cameBack && keys.get(at)) || `pin-${++count}`;
	keys.set(at, key);
	return key;
}
