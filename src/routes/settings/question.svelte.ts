export interface Question { title: string; text: string; action: string; run: () => unknown }

// A little longer than a sheet needs to slide away. One that is opened again before that stays without function.
const CLOSING_MS = 260;

/** The question a screen asks before it goes on. The words stay while the sheet closes. */
export function questions() {
	let current = $state.raw<Question | null>(null);
	let last = $state.raw<Question | null>(null);
	let closedAt = -Infinity;
	let waiting: ReturnType<typeof setTimeout> | undefined;
	return {
		get open() {
			return current !== null;
		},
		get last() {
			return last;
		},
		ask(q: Question) {
			clearTimeout(waiting);
			const wait = closedAt + CLOSING_MS - performance.now();
			if (wait > 0) waiting = setTimeout(() => (current = last = q), wait);
			else current = last = q;
		},
		close() {
			if (current) closedAt = performance.now();
			current = null;
		}
	};
}
