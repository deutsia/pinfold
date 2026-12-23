import type { Topic } from '../api/index.ts';
import type { BoardRef, PersonRef } from '../api/types.ts';
import type { Follows } from './contracts.ts';
import { save, type Change } from './db.ts';
import type { Follow } from './model.ts';
import { followTable, type Entry } from './tables.svelte.ts';
import { topicTitle } from './topics.ts';
import { uniqueBy } from './validate.ts';

// Keys ignore case, and topics go by name because older follows have no topic id.
export const topicKey = (name: string) => `topic:${name.trim().toLowerCase()}`;
export const boardKey = (username: string, slug: string) => `board:${username}/${slug}`.toLowerCase();
export const personKey = (username: string) => `person:${username.toLowerCase()}`;

export const followTopic = (topic: Topic, addedAt = Date.now()): Follow => ({
	kind: 'topic', key: topicKey(topic.name), topic, addedAt
});
export const followBoard = (board: BoardRef, addedAt = Date.now()): Follow => ({
	kind: 'board', key: boardKey(board.username, board.slug), board, addedAt
});
export const followPerson = (person: PersonRef, addedAt = Date.now()): Follow => ({
	kind: 'person', key: personKey(person.username), person, addedAt
});

export function followName(f: Follow): string {
	switch (f.kind) {
		case 'topic':
			return topicTitle(f.topic.name);
		case 'board':
			return f.board.name || f.board.slug;
		case 'person':
			return f.person.name || f.person.username;
	}
}

const list = $derived(followTable.entries.map((e) => e.value));

/** First in the list is shown first; repeated keys are dropped. */
export function followEntries(next: Follow[]): Entry<Follow>[] {
	const unique = uniqueBy(next, (f) => f.key);
	return unique.map((value, i) => {
		const order = unique.length - i;
		const old = followTable.get(value.key);
		return old?.value === value && old.order === order ? old : { key: value.key, order, value };
	});
}

const change = (plan: () => Change[]) => save([followTable], plan);

export const follows: Follows = {
	get list() {
		return list;
	},
	isFollowed: (key) => followTable.get(key) !== undefined,
	toggle: (follow) =>
		change(() => {
			const now = followTable.entries;
			const last = now[now.length - 1]?.order ?? 0;
			return [
				followTable.change(
					followTable.get(follow.key)
						? now.filter((e) => e.key !== follow.key)
						: [...now, { key: follow.key, order: last - 1, value: follow }]
				)
			];
		}),
	replaceAll: (next) => change(() => [followTable.change(followEntries(next))])
};
