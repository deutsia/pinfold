import type { Topic } from '../api/index.ts';
import { t, upperFirst, type Key } from '../i18n/index.svelte.ts';

/** Most have no id: only ids seen in Pinterest's own answers are listed. The rest are found by search. */
const topic = (name: string, id: string | null = null): Topic => ({ id, name });

/** Broad subjects for the first-run choice. The English name stands for the topic in every language: in follows, backups and drawings. The first 12 are also the "Look around" list in Search. */
export const TOPICS: readonly Topic[] = [
	topic('interior design'), topic('recipes'), topic('nature'), topic('illustration'),
	topic('outfits'), topic('animals', '925056443165'), topic('architecture'), topic('gardening'),
	topic('photography'), topic('crafts'), topic('travel'), topic('hairstyles'),
	topic('baking'), topic('drawing'), topic('tattoos'), topic('nails'),
	topic('knitting'), topic('small kitchens'), topic('typography'), topic('watercolor'),
	topic('ceramics'), topic('wallpapers'), topic('hiking'), topic('vintage cars')
];

/** A map, because anything can be looked up in it: an object also has a "constructor". */
const WORDS: ReadonlyMap<string, TopicKey> = new Map(Object.entries({
	'interior design': 'topic.interiorDesign', recipes: 'topic.recipes', nature: 'topic.nature', illustration: 'topic.illustration',
	outfits: 'topic.outfits', animals: 'topic.animals', architecture: 'topic.architecture', gardening: 'topic.gardening',
	photography: 'topic.photography', crafts: 'topic.crafts', travel: 'topic.travel', hairstyles: 'topic.hairstyles',
	baking: 'topic.baking', drawing: 'topic.drawing', tattoos: 'topic.tattoos', nails: 'topic.nails',
	knitting: 'topic.knitting', 'small kitchens': 'topic.smallKitchens', typography: 'topic.typography', watercolor: 'topic.watercolor',
	ceramics: 'topic.ceramics', wallpapers: 'topic.wallpapers', hiking: 'topic.hiking', 'vintage cars': 'topic.vintageCars'
} as const satisfies Record<string, TopicKey>));
type TopicKey = Extract<Key, `topic.${string}`>;

/** The name in the user's language. A topic somebody typed stays in the words it was typed in. */
export function topicWords(name: string): string {
	const key = WORDS.get(name.trim().toLowerCase());
	return key ? t(key) : name;
}
/** What a topic is searched with, in the user's language. The built-in Hairstyles is made of two searches. */
export const topicSearches = (name: string): string[] =>
	name.trim().toLowerCase() === 'hairstyles' ? [t('topic.hairstylesEuropean'), t('topic.hairstylesAsian')] : [topicWords(name)];

/** Topics are kept as people type them, mostly in lower case. */
export const topicTitle = (name: string) => upperFirst(topicWords(name));

/** What somebody typed. One of the topics above is recognized in their language, so that it is followed only once. */
export function topicFrom(typed: string): Topic {
	const same = (name: string) => name.trim().toLocaleLowerCase() === typed.trim().toLocaleLowerCase();
	return TOPICS.find(({ name }) => same(name) || same(topicWords(name))) ?? { id: null, name: typed.trim() };
}

export const LOOK_AROUND: readonly Topic[] = TOPICS.slice(0, 12);

/** For people who follow nothing: a place, something for the home or the hands, something to wear or look at. */
const DAYS: readonly (readonly string[])[] = [
	['travel', 'interior design', 'outfits'],
	['nature', 'recipes', 'illustration'],
	['architecture', 'crafts', 'photography'],
	['gardening', 'small kitchens', 'watercolor'],
	['travel', 'ceramics', 'outfits'],
	['nature', 'interior design', 'drawing'],
	['hiking', 'baking', 'photography']
];

/** What Home shows on a given day: the same all day, all groups in turn. No request is involved. */
export function topicsOfDay(day: Date = new Date()): Topic[] {
	const n = Math.floor(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) / 86_400_000);
	return DAYS[n % DAYS.length].map((name) => TOPICS.find((topic) => topic.name === name)!);
}
