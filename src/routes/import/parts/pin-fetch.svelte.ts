import { getPin, toApiError } from '$lib/api/index.ts';
import { ApiError, type Pin, type PinId } from '$lib/api/types.ts';
import { hasPicture, library } from '$lib/data/library.svelte.ts';
import { pause } from './pause.ts';

const GAP_MS = 500;
/** So many unreadable answers in a row mean that it is not about the single pin. */
const UNREADABLE = 3;

/** Asks Pinterest for the pins of an old code, one after another. Pins that are saved here are not asked for. */
export class PinFetch {
	found = $state.raw<Pin[]>([]);
	/** Pinterest does not have them any more. */
	gone = $state(0);
	unreadable = $state(0);
	/** Why it stopped. start() goes on from there. */
	error = $state.raw<ApiError | null>(null);
	running = $state(false);

	readonly #ids: PinId[];
	readonly #gap: number;
	readonly #given: ReadonlyMap<PinId, Pin>;
	#at = $state(0);
	#row = 0;
	#abort: AbortController | null = null;

	constructor(ids: PinId[], gap = GAP_MS, given: Pin[] = []) {
		this.#given = new Map(given.map((p) => [p.id, p]));
		this.#ids = ids;
		this.#gap = gap;
	}

	get total() { return this.#ids.length; }
	get done() { return this.#at; }
	get finished() { return this.#at >= this.#ids.length; }

	async start(): Promise<void> {
		if (this.running) return;
		const mine = (this.#abort = new AbortController());
		this.running = true;
		this.error = null;
		this.#row = 0;
		let asked = false;
		while (!this.finished && !mine.signal.aborted) {
			const id = this.#ids[this.#at];
			const own = library.get(id) ?? this.#given.get(id);
			if (own && hasPicture(own)) this.found = [...this.found, own];
			else {
				if (asked) await pause(this.#gap);
				if (mine.signal.aborted) break;
				asked = true;
				try {
					const pin = await getPin(id, { signal: mine.signal });
					if (mine.signal.aborted) break;
					// Pinterest may answer with the number of the pin that took its place.
					if (!this.found.some((p) => p.id === pin.id)) this.found = [...this.found, pin];
					this.#row = 0;
				} catch (e) {
					if (mine.signal.aborted) break;
					const error = toApiError(e);
					if (error.kind === 'not-found') {
						this.gone++;
						this.#row = 0;
					} else if (error.kind === 'unreadable' && ++this.#row < UNREADABLE) this.unreadable++;
					else {
						if (error.kind === 'unreadable') {
							// Ask for these again as well.
							this.#at -= this.#row - 1;
							this.unreadable -= this.#row - 1;
						}
						this.error = error;
						break;
					}
				}
			}
			this.#at++;
		}
		this.running = false;
	}

	stop(): void {
		this.#abort?.abort();
	}
}
