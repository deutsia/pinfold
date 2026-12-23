import { suggest } from '../api/index.ts';

const WAIT_MS = 300;
const SHORTEST = 2;

/** Pinterest's completions while typing. Only used when the user has turned them on. */
export class OnlineSuggestions {
	words = $state.raw<string[]>([]);
	#timer: ReturnType<typeof setTimeout> | undefined;
	#running: AbortController | null = null;

	/** Waits for a pause in typing. An older question is dropped, a failure shows nothing. */
	ask(typed: string) {
		this.stop();
		const term = typed.trim();
		if (term.length < SHORTEST) {
			this.words = [];
			return;
		}
		this.#timer = setTimeout(async () => {
			const mine = (this.#running = new AbortController());
			const words = await suggest(term, { signal: mine.signal }).catch(() => []);
			if (this.#running === mine) this.words = words;
		}, WAIT_MS);
	}

	stop() {
		clearTimeout(this.#timer);
		this.#running?.abort();
		this.#running = null;
	}

	clear() {
		this.stop();
		this.words = [];
	}
}
