import { screenKey } from '$lib/app/index.ts';
import { alsoClear } from '$lib/list/index.ts';

export interface Model {
	/** The screen is left. Running requests stop; what has arrived stays for the way back. */
	pause(): void;
}

const KEEP = 15;
const visits = new Map<string, Model>();
alsoClear(() => visits.clear());

/**
 * What a screen showed is kept for as long as the user can return to it, so that going back finds it as it was.
 * Opening the same address anew starts afresh. Call it while the screen is created.
 */
export function visit<M extends Model>(name: string, make: () => M): { key: string; model: M } {
	const key = `${screenKey()} ${name}`;
	const model = (visits.get(key) as M | undefined) ?? make();
	visits.delete(key);
	visits.set(key, model);
	for (const first of visits.keys()) {
		if (visits.size <= KEEP) break;
		visits.delete(first);
	}
	return { key, model };
}

