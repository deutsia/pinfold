import type { Topic } from '../api/index.ts';

/** Most have no id: only ids seen in Pinterest's own answers are listed. The rest are found by search. */
const topic = (name: string, id: string | null = null): Topic => ({ id, name });

/** Topics are kept as people type them, mostly in lower case. */
export const topicTitle = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/** Broad subjects for the first-run choice. The first 12 are also the "Look around" list in Search. */
export const TOPICS: readonly Topic[] = [
	topic('interior design'), topic('recipes'), topic('nature'), topic('illustration'),
	topic('outfits'), topic('animals', '925056443165'), topic('architecture'), topic('gardening'),
	topic('photography'), topic('crafts'), topic('travel'), topic('hairstyles'),
	topic('baking'), topic('drawing'), topic('tattoos'), topic('nails'),
	topic('knitting'), topic('small kitchens'), topic('typography'), topic('watercolor'),
	topic('ceramics'), topic('wallpapers'), topic('hiking'), topic('vintage cars')
];

export const LOOK_AROUND: readonly Topic[] = TOPICS.slice(0, 12);

/** What Explore shows on a given day: the same all day, all subjects in turn. No request is involved. */
export function topicsOfDay(day: Date = new Date(), count = 3): Topic[] {
	const n = Math.floor(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) / 86_400_000);
	const wanted = Math.min(count, TOPICS.length);
	return Array.from({ length: wanted }, (_, i) => TOPICS[(n * wanted + i) % TOPICS.length]);
}
