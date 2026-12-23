export interface Question { title: string; text: string; action: string; run: () => unknown }

/** The question a screen asks before it goes on. The words stay while the sheet closes. */
export function questions() {
	let current = $state.raw<Question | null>(null);
	let last = $state.raw<Question | null>(null);
	return {
		get open() {
			return current !== null;
		},
		get last() {
			return last;
		},
		ask(q: Question) {
			current = last = q;
		},
		close() {
			current = null;
		}
	};
}
