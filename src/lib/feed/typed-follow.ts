import { getBoard, getProfile, toApiError } from '../api/index.ts';
import { resolveShortLink } from '../api/short-link.ts';
import { parsePinterestLink, type PinterestTarget } from '../api/urls.ts';
import { followBoard, followPerson, follows, followTopic } from '../data/follows.svelte.ts';
import type { Follow } from '../data/model.ts';
import { mentionsShare } from '../data/share-link.ts';
import { topicFrom } from '../data/topics.ts';
import { sentences, t } from '../i18n/index.svelte.ts';
import { describe } from '../ui/failure.ts';

const LONGEST = 100;

/** What to follow, or a sentence that says why not. `pin` is the picture a link leads to. `off`: it works without an instance. */
export type Typed = { follow: Follow } | { problem: string; pin?: string; off?: boolean };

const topic = (words: string): Typed => ({ follow: followTopic(topicFrom(words.slice(0, LONGEST).toWellFormed())) });

/** Asks for the right name and address. Only an answer that there is no such thing counts against it. */
async function checked(guess: Follow, missing: string, ask: () => Promise<Follow>): Promise<Typed> {
	if (follows.isFollowed(guess.key)) return { follow: guess };
	try {
		return { follow: await ask() };
	} catch (e) {
		return toApiError(e).kind === 'not-found' ? { problem: missing } : { follow: guess };
	}
}

function person(username: string): Promise<Typed> {
	const guess = followPerson({ username, name: '', avatar: null });
	return checked(guess, t('follow.nobody', { name: `@${username}` }), async () => {
		const found = await getProfile(username);
		return followPerson({ username: found.username, name: found.name, avatar: found.avatar });
	});
}

function board(username: string, slug: string): Promise<Typed> {
	const guess = followBoard({ id: null, name: slug.replaceAll('-', ' '), username, slug });
	return checked(guess, t('board.gone'), async () => {
		const { id, name, username: owner, slug: address } = await getBoard(username, slug);
		return followBoard({ id, name, username: owner, slug: address });
	});
}

async function behindShortLink(url: string): Promise<Typed> {
	try {
		const target = await resolveShortLink(url);
		return target ? await behind(target) : { problem: t('link.leadsNowhere') };
	} catch (e) {
		const { kind } = toApiError(e);
		if (kind === 'not-on-route') return { problem: t('link.notWithInstance'), off: true };
		const why = kind === 'offline' ? t('fail.offline') : kind === 'not-found' ? '' : describe(kind).text;
		return { problem: sentences(t('link.notOpened', { link: url.replace('https://', '') }), why) };
	}
}

async function behind(target: PinterestTarget): Promise<Typed> {
	switch (target.kind) {
		case 'board':
			return board(target.username, target.slug);
		case 'profile':
			return person(target.username);
		case 'search':
			return topic(target.query);
		case 'pin':
			return { problem: t('follow.wrongLink'), pin: target.id };
		case 'short':
			return behindShortLink(target.url);
	}
}

async function wanted(value: string): Promise<Typed> {
	const link = parsePinterestLink(value);
	if (link) return behind(link);
	const name = /^@([\w-]+)$/.exec(value)?.[1];
	if (name) return person(name);
	if (value === '@') return { problem: t('follow.nothing') };
	if (value.startsWith('@')) return { problem: t('follow.noName') };
	return /^https?:\/\//i.test(value) || mentionsShare(value) ? { problem: t('follow.otherSite') } : topic(value.replace(/\s+/g, ' '));
}

/** For a typed topic, an @name or a pasted link. People, boards and short links are looked up, topics are not. */
export async function typedFollow(text: string): Promise<Typed> {
	const value = text.trim();
	if (value === '') return { problem: t('follow.nothing') };
	const found = await wanted(value);
	return 'follow' in found && follows.isFollowed(found.follow.key) ? { problem: t('follow.already') } : found;
}
