import { flushSync, tick } from 'svelte';
import { reducedMotion } from './theme.ts';

// The View Transitions API is in every WebView the app accepts (111 and later).

let id = $state<string | null>(null);

/** The picture that grows from its place in a list to its own page, and back. */
export const hero = {
	/** For view-transition-name. Set only while something moves, because no two elements on the screen may have it. */
	name: (pin: string): string | undefined => (pin === id ? 'hero' : undefined)
};

let moving: ViewTransition | null = null;
let last: Promise<void> = Promise.resolve();

/**
 * The change that was asked for last has been made. Two moves at once leave SvelteKit with the address of one screen and
 * the content of the other, so each move waits for the one before.
 */
export const changed = (): Promise<void> => last;

/** Runs `change` so that what is on the screen before turns into what is there after it. */
export function transition(pin: string | null, change: () => unknown): Promise<void> {
	const mine = last.then(() => run(pin, change));
	last = mine.catch(() => {});
	return mine;
}

async function run(pin: string | null, change: () => unknown): Promise<void> {
	if (reducedMotion() || !('startViewTransition' in document) || document.hidden) return void (await change());
	moving?.skipTransition();
	flushSync(() => (id = pin));
	const mine = (moving = document.startViewTransition(async () => {
		await change();
		await tick();
	}));
	// Skipped, for example because the next one has started. The change itself is done all the same.
	mine.ready.catch(() => {});
	mine.finished
		.catch(() => {})
		.finally(() => {
			if (moving === mine) moving = id = null;
		});
	await mine.updateCallbackDone;
}
