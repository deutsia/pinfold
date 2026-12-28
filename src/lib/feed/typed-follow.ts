import { parsePinterestLink } from '../api/urls.ts';
import { followBoard, followPerson, follows, followTopic } from '../data/follows.svelte.ts';
import type { Follow } from '../data/model.ts';
import { topicFrom } from '../data/topics.ts';
import { t } from '../i18n/index.svelte.ts';

const LONGEST = 100;

function wanted(value: string): Follow | string {
	const link = parsePinterestLink(value);
	switch (link?.kind) {
		case 'board':
			return followBoard({ id: null, name: link.slug.replaceAll('-', ' '), username: link.username, slug: link.slug });
		case 'profile':
			return followPerson({ username: link.username, name: '', avatar: null });
		case 'search':
			return followTopic(topicFrom(link.query.slice(0, LONGEST)));
		case 'pin':
		case 'short':
			return t('follow.wrongLink');
	}
	if (/^https?:\/\//i.test(value)) return t('follow.otherSite');
	return followTopic(topicFrom(value.replace(/\s+/g, ' ').slice(0, LONGEST).toWellFormed()));
}

/** What to follow for a typed topic or a pasted link, or a sentence that says why not. */
export function typedFollow(text: string): Follow | string {
	const value = text.trim();
	if (value === '') return t('follow.nothing');
	const follow = wanted(value);
	return typeof follow !== 'string' && follows.isFollowed(follow.key) ? t('follow.already') : follow;
}
