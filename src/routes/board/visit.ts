import { navigating } from '$app/state';

export interface Model {
	/** The screen is left. Running requests stop; what has arrived stays for the way back. */
	pause(): void;
}

const KEEP = 5;
const visits = new Map<string, { key: string; model: Model }>();
let count = 0;

/**
 * What a screen showed is kept with its history entry, so that going back finds it as it was.
 * Opening the same address anew starts afresh. Call it while the screen is created.
 */
export function visit<M extends Model>(name: string, make: () => M): { key: string; model: M } {
	const entry = (history.state as Record<string, unknown> | null)?.['sveltekit:history'] ?? 0;
	const place = `${entry} ${name}`;
	const old = navigating.type === 'popstate' ? visits.get(place) : undefined;
	const now = old ?? { key: `${name}#${++count}`, model: make() };
	visits.delete(place);
	visits.set(place, now);
	for (const first of visits.keys()) {
		if (visits.size <= KEEP) break;
		visits.delete(first);
	}
	return now as { key: string; model: M };
}
