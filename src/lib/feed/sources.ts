import {
	ApiError, getBoard, getBoardPins, getProfilePins, getTopicPins, isNumericId, toApiError, type Opts, type Page, type Pin, type Topic
} from '../api/index.ts';
import { boardKey, followName, personKey, topicKey } from '../data/follows.svelte.ts';
import type { Follow } from '../data/model.ts';
import { goesOn } from './places.ts';
import { topicSearches, topicsOfDay, topicWords } from '../data/topics.ts';

/** One place Home takes pictures from. */
export interface Source {
	key: string;
	name: string;
	load(o: Opts): Promise<Page<Pin>>;
}

/** Ids that were looked up, because the follow had none or an old one. */
const foundIds = new Map<string, string>();

async function lookUp(key: string, username: string, slug: string, signal?: AbortSignal): Promise<string> {
	const { id } = await getBoard(username, slug, { signal });
	if (!isNumericId(id)) throw new ApiError('unreadable');
	foundIds.set(key, id);
	return id;
}

/** Most topics are found by search, with the words of the user's language. Several searches take turns. */
async function loadTopic(topic: Topic, o: Opts): Promise<Page<Pin>> {
	const names = topicSearches(topic.name);
	if (names.length === 1) return getTopicPins({ ...topic, name: names[0] }, o);
	// One place for each search. Null is one that has no more.
	const cursors: (string | null)[] = o.cursor ? JSON.parse(o.cursor) : names.map(() => '');
	const answers = await Promise.allSettled(
		names.map((name, i) => (cursors[i] === null ? { items: [], next: null } : getTopicPins({ id: null, name }, { ...o, cursor: cursors[i] || null })))
	);
	const failed = answers.find((a) => a.status === 'rejected');
	if (failed && answers.every((a, i) => a.status === 'rejected' || cursors[i] === null)) throw failed.reason;
	const lists = answers.map((a) => (a.status === 'fulfilled' ? a.value.items : []));
	const items = Array.from({ length: Math.max(...lists.map((l) => l.length)) }, (_, i) => lists.flatMap((l) => l.slice(i, i + 1))).flat();
	// A search that failed is asked for the same page again next time.
	const next = answers.map((a, i) => (a.status === 'fulfilled' ? a.value.next : cursors[i]));
	return { items, next: next.every((n) => n === null) ? null : JSON.stringify(next) };
}

export function sourceOf(follow: Follow): Source {
	const { key } = follow;
	const name = followName(follow);
	switch (follow.kind) {
		case 'topic':
			return { key, name, load: goesOn(key, (o) => loadTopic(follow.topic, o)) };
		case 'person': {
			const { username } = follow.person;
			return { key, name, load: (o) => getProfilePins(username, o) };
		}
		case 'board': {
			const { id, username, slug } = follow.board;
			return {
				key,
				name,
				async load(o) {
					const known = foundIds.get(key) ?? id;
					if (!isNumericId(known)) return getBoardPins(await lookUp(key, username, slug, o.signal), o);
					try {
						return await getBoardPins(known, o);
					} catch (e) {
						// A board that was made again under the same address has a new id.
						if (toApiError(e).kind !== 'not-found' || foundIds.has(key) || !slug) throw e;
						const now = await lookUp(key, username, slug, o.signal);
						if (now === known) throw e;
						return getBoardPins(now, o);
					}
				}
			};
		}
	}
}

/** For people who follow nothing: three broad subjects, chosen on the phone. */
export const exploreSources = (day = new Date()): Source[] =>
	topicsOfDay(day).map((topic) => {
		const key = topicKey(topic.name);
		return { key, name: topicWords(topic.name), load: goesOn(key, (o) => loadTopic(topic, o)) };
	});

/** Follows a pin could have come from, judging by the pin alone. */
export function keysOfPin(pin: Pin): string[] {
	const { board, author } = pin;
	return [...(board ? [boardKey(board.username, board.slug)] : []), ...(author ? [personKey(author.username)] : [])];
}
