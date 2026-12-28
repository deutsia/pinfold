import { getPin, getRelated, isNumericId, newTry, toApiError } from '../api/index.ts';
import type { ApiError, Page, Pin, PinId } from '../api/types.ts';
import { history } from '../data/history.svelte.ts';
import { library } from '../data/library.svelte.ts';
import { mergePin } from './merge.ts';

interface Answer { pin: Pin | null; gone: boolean }
const KEEP = 20;
/** Answers of this session, so that going back asks nothing and the page has its old height at once. */
const answers = new Map<PinId, Answer>();

function remember(id: PinId, answer: Answer) {
	answers.delete(id);
	answers.set(id, answer);
	if (answers.size > KEEP) answers.delete(answers.keys().next().value!);
}
export const forgetAnswers = () => answers.clear();

/** From the tile, else from what is stored on the phone. */
export function knownPin(id: PinId, given?: Pin | null): Pin | null {
	if (given?.id === id) return given;
	return library.get(id) ?? history.entries.find((e) => e.pin.id === id)?.pin ?? null;
}

/** One pin on the screen. What is known shows at once; the request only adds to it and can fail without harm. */
export function pinDetails(id: PinId, first: Pin | null) {
	let answer = $state.raw<Answer | null>(answers.get(id) ?? null);
	let error = $state.raw<ApiError | null>(null);
	let loading = $state(false);
	let running: AbortController | null = null;

	const pin = $derived(first && answer?.pin ? mergePin(first, answer.pin) : (first ?? answer?.pin ?? null));

	async function load(): Promise<void> {
		if (running || answer) return;
		const mine = (running = new AbortController());
		const again = error !== null;
		error = null;
		loading = true;
		try {
			answer = { pin: await newTry(again, getPin(id, { signal: mine.signal })), gone: false };
			remember(id, answer);
		} catch (e) {
			if (running !== mine) return;
			const failure = toApiError(e);
			if (failure.kind === 'not-found' && isNumericId(id)) {
				answer = { pin: null, gone: true };
				remember(id, answer);
			} else error = failure;
		} finally {
			if (running === mine) {
				running = null;
				loading = false;
			}
		}
	}

	return {
		get pin() { return pin; },
		get loading() { return loading; },
		get error() { return error; },
		/** Pinterest says there is no such pin. */
		get gone() { return answer?.gone ?? false; },
		/** Only numeric ids can be asked for. For the others the tile is all there is. */
		start: () => (isNumericId(id) ? load() : Promise.resolve()),
		cancel() {
			running?.abort();
		},
		dispose() {
			const last = running;
			running = null;
			last?.abort();
		}
	};
}
export type PinDetails = ReturnType<typeof pinDetails>;

/** An id Pinterest is never asked about, so that getRelated() searches for the words of the pin. */
const BY_WORDS = 'words';

/** More like this. Where the related feed cannot answer, a search for the words of the pin can. */
export async function loadRelated(pin: Pin, cursor: string | null, signal: AbortSignal): Promise<Page<Pin>> {
	const byWords = cursor?.startsWith('w:') ?? false;
	const search = async (at: string | null): Promise<Page<Pin>> => {
		const { items, next } = await getRelated({ ...pin, id: BY_WORDS }, { cursor: at, signal });
		return { items, next: next === null ? null : `w:${next}` };
	};
	let page: Page<Pin>;
	if (byWords) page = await search(cursor!.slice(2));
	else {
		try {
			page = await getRelated(pin, { cursor, signal });
		} catch (e) {
			const { kind } = toApiError(e);
			if (cursor !== null || !isNumericId(pin.id) || (kind !== 'not-found' && kind !== 'not-on-route')) throw e;
			page = await search(null);
		}
	}
	// An instance gives the same picture another id.
	const own = new Set([...pin.image.sizes, pin.image.original].map((s) => s?.url));
	return { items: page.items.filter((p) => p.id !== pin.id && !p.image.sizes.some((s) => own.has(s.url))), next: page.next };
}
