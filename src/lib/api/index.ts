import { health } from '../instance-health.svelte.ts';
import { Router } from '../native/index.ts';
import { isNumericId } from './ids.ts';
import { instanceSearchUrl, isInstanceCursor, readInstancePage } from './instance.ts';
import {
	parseBoard, parsePin, parseProfile, readBoards, readOne, readPeople, readPins, readSections, readSuggestions
} from './parse.ts';
import { ask, INSTANCE_PAUSE_MS, path, searchPath, send, toApiError, type Opts } from './request.ts';
import { ApiError, type Board, type BoardSection, type Page, type Pin, type PinId, type Profile } from './types.ts';

export * from './types.ts';
export { isFromInstance, isNumericId } from './ids.ts';
export { newTry } from './new-try.ts';
export { toApiError } from './request.ts';
export type { Opts } from './request.ts';

export interface Topic { id: string | null; name: string }

const PAGE_SIZE = 25;
const MAX_SECTION_PAGES = 10;

const missing = (): Promise<never> => Promise.reject(new ApiError('not-found'));

async function currentConfig() {
	try {
		return (await Router.getRoute()).config;
	} catch (e) {
		throw toApiError(e);
	}
}

function searchOptions(query: string, scope: string) {
	return { query, scope, field_set_key: 'unauth_react', bookmarks: [''] };
}

const TOO_MANY = 429;
const AGAIN_MS = 1000;
/** A connection that broke off sooner than this is worth a second try. After a real timeout nobody wants to wait twice. */
const QUICK_MS = 5000;

async function askInstance(url: string, signal?: AbortSignal): Promise<Page<Pin>> {
	try {
		return readInstancePage(await send('instance-search', url, signal));
	} catch (e) {
		const { kind, status } = toApiError(e);
		// The router would lock for longer, and it cannot say so.
		throw new ApiError(kind, status, kind !== 'refused' ? 0 : status === TOO_MANY ? toApiError(e).retryAfterMs : INSTANCE_PAUSE_MS);
	}
}

/** The second try that is under way. True when the instance answered, false when not, null when nobody waits for it any more. */
let secondTry: Promise<boolean | null> | null = null;

async function askAgain(url: string, signal: AbortSignal | undefined, failed: ApiError): Promise<Page<Pin>> {
	// Home asks for several topics at once. One of them finds out for all.
	while (secondTry) if ((await secondTry) === false) throw failed;
	if (signal?.aborted) throw new ApiError('cancelled');
	const page = new Promise((go) => setTimeout(go, AGAIN_MS)).then(() => askInstance(url, signal));
	const mine = (secondTry = page.then(() => true, (e: ApiError) => (e.kind === 'cancelled' ? null : false)));
	void mine.then(() => (secondTry = null));
	return page;
}

/** Good instances fail now and then, so one that failed is asked once more. One that has just failed twice is left alone. */
async function searchInstance(url: string, signal?: AbortSignal): Promise<Page<Pin>> {
	const ended = health.searching();
	const start = performance.now();
	const mayPass = ({ kind, status }: ApiError) =>
		!health.failedWithin(INSTANCE_PAUSE_MS) &&
		(kind === 'refused' ? ![0, 404, TOO_MANY].includes(status) : kind === 'timeout' && performance.now() - start < QUICK_MS);
	try {
		const page = await askInstance(url, signal).catch((e: ApiError) => {
			if (!mayPass(e)) throw e;
			return askAgain(url, signal, e);
		});
		ended(null);
		return page;
	} catch (e) {
		const error = toApiError(e);
		ended(error);
		throw error;
	}
}

export async function searchPins(q: string, o?: Opts & { videosOnly?: boolean }): Promise<Page<Pin>> {
	const query = q.trim();
	const cursor = o?.cursor ?? null;
	const config = o?.videosOnly ? null : await currentConfig();
	if (config?.mode === 'instance') {
		return searchInstance(instanceSearchUrl(config.base, query, cursor), o?.signal);
	}
	// A cursor from an instance starts over; lists drop the repeats.
	const own = cursor && isInstanceCursor(cursor) ? null : cursor;
	const scope = o?.videosOnly ? 'videos' : 'pins';
	return ask('BaseSearchResource', searchPath(scope, query), searchOptions(query, scope), { ...o, cursor: own }, readPins);
}

export async function searchBoards(q: string, o?: Opts): Promise<Page<Board>> {
	const query = q.trim();
	return ask('BaseSearchResource', searchPath('boards', query), searchOptions(query, 'boards'), o, readBoards);
}

export async function searchPeople(q: string, o?: Opts): Promise<Page<Profile>> {
	const query = q.trim();
	return ask('BaseSearchResource', searchPath('users', query), searchOptions(query, 'users'), o, readPeople);
}

export async function suggest(term: string, o?: Opts): Promise<string[]> {
	const text = term.trim();
	if (text === '') return [];
	const options = { term: text, pin_scope: 'pins', count: 10 };
	return ask('AdvancedTypeaheadResource', '/', options, { signal: o?.signal }, readSuggestions);
}

export async function getPin(id: PinId, o?: Opts): Promise<Pin> {
	if (!isNumericId(id)) return missing();
	const options = { id, field_set_key: 'unauth_react_main_pin' };
	return ask('PinResource', path('pin', id), options, { signal: o?.signal }, readOne(parsePin));
}

/** Pinterest's own words for the picture come first: titles are often long, or advertising. */
function similarWords(pin: Pin): string {
	const text = pin.tags.slice(0, 2).join(' ') || pin.title || pin.alt || pin.description || pin.board?.name || '';
	return text.split(/\s+/).slice(0, 10).join(' ').slice(0, 100);
}

/** False for a picture without a pin of its own and without a word about it, as instances send them. */
export const canFindRelated = (pin: Pin): boolean => isNumericId(pin.id) || similarWords(pin) !== '';

export async function getRelated(pin: Pin, o?: Opts): Promise<Page<Pin>> {
	if (isNumericId(pin.id)) {
		const options = { pin: pin.id, field_set_key: 'unauth_react' };
		return ask('RelatedPinFeedResource', path('pin', pin.id), options, o, readPins);
	}
	const words = similarWords(pin);
	if (words === '') return { items: [], next: null };
	const page = await searchPins(words, o);
	return { items: page.items.filter((p) => p.id !== pin.id), next: page.next };
}

export async function getBoard(username: string, slug: string, o?: Opts): Promise<Board> {
	if (!username || !slug) return missing();
	const options = { username, slug, field_set_key: 'profile_grid_item' };
	return ask('BoardResource', path(username, slug), options, { signal: o?.signal }, readOne(parseBoard));
}

export async function getBoardPins(boardId: string, o?: Opts): Promise<Page<Pin>> {
	if (!isNumericId(boardId)) return missing();
	const options = {
		board_id: boardId, field_set_key: 'react_grid_pin', filter_section_pins: false, page_size: PAGE_SIZE
	};
	return ask('BoardFeedResource', '/', options, o, readPins);
}

export async function getBoardSections(boardId: string, o?: Opts): Promise<BoardSection[]> {
	if (!isNumericId(boardId)) return missing();
	const found = new Map<string, BoardSection>();
	let cursor: string | null = null;
	for (let n = 0; n < MAX_SECTION_PAGES; n++) {
		const page: Page<BoardSection> = await ask(
			'BoardSectionsResource', '/', { board_id: boardId }, { signal: o?.signal, cursor }, readSections
		);
		for (const s of page.items) found.set(s.id, s);
		if (page.next === null || page.next === cursor) break;
		cursor = page.next;
	}
	return [...found.values()];
}

export async function getSectionPins(sectionId: string, o?: Opts): Promise<Page<Pin>> {
	if (!isNumericId(sectionId)) return missing();
	const options = { section_id: sectionId, field_set_key: 'react_grid_pin', page_size: PAGE_SIZE };
	return ask('BoardSectionPinsResource', '/', options, o, readPins);
}

export async function getProfile(username: string, o?: Opts): Promise<Profile> {
	if (!username) return missing();
	const options = { username, field_set_key: 'unauth_profile' };
	return ask('UserResource', path(username), options, { signal: o?.signal }, readOne(parseProfile));
}

export async function getProfileBoards(username: string, o?: Opts): Promise<Page<Board>> {
	if (!username) return missing();
	const options = {
		username, field_set_key: 'profile_grid_item', sort: 'last_pinned_to', filter_stories: false, page_size: PAGE_SIZE
	};
	return ask('BoardsFeedResource', path(username), options, o, readBoards);
}

export async function getProfilePins(username: string, o?: Opts): Promise<Page<Pin>> {
	if (!username) return missing();
	// With other field sets this resource answers with pins that have neither id nor picture.
	const options = { username, field_set_key: 'mobile_grid_item', is_own_profile_pins: false, page_size: PAGE_SIZE };
	return ask('UserPinsResource', path(username), options, o, readPins);
}

const TOPIC_SEARCH = 'search:';
/** Reasons to look the topic up by name instead: its id is gone, the resource is, or an instance cannot do it. */
const TOPIC_FALLBACK = new Set(['not-found', 'unreadable', 'not-on-route']);

export async function getTopicPins(topic: Topic, o?: Opts): Promise<Page<Pin>> {
	const name = topic.name.trim();
	if (isNumericId(topic.id) && !o?.cursor) {
		const options = { interest: topic.id, field_set_key: 'unauth_react', add_vase: true };
		try {
			const { items } = await ask('BestPinsFeedAltResource', '/', options, o, readPins);
			// The topic feed has a single page, so the search takes over from its first one.
			if (items.length > 0 || name === '') return { items, next: name === '' ? null : TOPIC_SEARCH };
		} catch (e) {
			if (name === '' || !TOPIC_FALLBACK.has(toApiError(e).kind)) throw e;
		}
	}
	if (name === '') return missing();
	const cursor = o?.cursor?.startsWith(TOPIC_SEARCH) ? o.cursor.slice(TOPIC_SEARCH.length) : '';
	const page = await searchPins(name, { signal: o?.signal, cursor: cursor || null });
	return { items: page.items, next: page.next === null ? null : TOPIC_SEARCH + page.next };
}
