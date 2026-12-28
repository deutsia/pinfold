import { newTry, toApiError } from '$lib/api/index.ts';
import { ApiError } from '$lib/api/types.ts';

/** One thing that is loaded by itself, so that its failure touches nothing else. */
export class Single<T> {
	value = $state.raw<T | null>(null);
	error = $state.raw<ApiError | null>(null);
	loading = $state(false);

	readonly #ask: (signal: AbortSignal) => Promise<T>;
	#running: AbortController | null = null;

	constructor(ask: (signal: AbortSignal) => Promise<T>) {
		this.#ask = ask;
	}

	#stop() {
		this.#running?.abort();
		this.#running = null;
		this.loading = false;
	}

	/** The old value stays until the new one is there. */
	async load(): Promise<void> {
		this.#stop();
		const mine = (this.#running = new AbortController());
		const again = this.error !== null;
		this.loading = true;
		this.error = null;
		try {
			const value = await newTry(again, this.#ask(mine.signal));
			if (this.#running !== mine) return;
			this.value = value;
		} catch (e) {
			if (this.#running !== mine) return;
			this.error = toApiError(e);
		}
		this.#running = null;
		this.loading = false;
	}

	async start(): Promise<void> {
		if (this.value === null && !this.error && !this.loading) await this.load();
	}

	cancel() {
		if (!this.#running) return;
		this.#stop();
		this.error = new ApiError('cancelled');
	}

	/** After this, start() asks again if there is no value yet. */
	pause() {
		this.#stop();
		if (this.value === null) this.error = null;
	}
}
