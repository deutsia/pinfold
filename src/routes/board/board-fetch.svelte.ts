import { getBoardPins, newTry, toApiError } from '$lib/api/index.ts';
import type { ApiError, Pin } from '$lib/api/types.ts';

const GAP_MS = 500;

/** Reads a whole board, page after page. */
export class BoardFetch {
	found = $state.raw<Pin[]>([]);
	/** Why it stopped. start() goes on from there. */
	error = $state.raw<ApiError | null>(null);
	running = $state(false);
	finished = $state(false);

	readonly #id: string;
	readonly #gap: number;
	readonly #seen = new Set<string>();
	#cursor: string | null = null;
	#abort: AbortController | null = null;

	constructor(id: string, gap = GAP_MS) {
		this.#id = id;
		this.#gap = gap;
	}

	async start(): Promise<void> {
		if (this.running || this.finished) return;
		const mine = (this.#abort = new AbortController());
		const again = this.error !== null;
		this.running = true;
		this.error = null;
		while (!this.finished && !mine.signal.aborted) {
			try {
				const { items, next } = await newTry(again, getBoardPins(this.#id, { cursor: this.#cursor, signal: mine.signal }));
				if (mine.signal.aborted) break;
				this.found = [...this.found, ...items.filter((p) => !this.#seen.has(p.id) && this.#seen.add(p.id))];
				this.#cursor = next;
				this.finished = next === null;
			} catch (e) {
				if (!mine.signal.aborted) this.error = toApiError(e);
				break;
			}
			if (!this.finished) await new Promise((done) => setTimeout(done, this.#gap));
		}
		this.running = false;
	}

	stop(): void {
		this.#abort?.abort();
	}
}
