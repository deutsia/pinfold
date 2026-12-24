import { LOOK_AROUND, TOPICS, topicWords } from '../data/topics.ts';

export { LOOK_AROUND };
export const MAX_SUGGESTIONS = 8;

const fold = (s: string) => s.trim().toLowerCase();

/** Where the typed text starts a word in `words`, or -1. */
function matchAt(words: string, typed: string): number {
	const text = words.toLowerCase();
	for (let at = text.indexOf(typed); at >= 0; at = text.indexOf(typed, at + 1)) {
		if (at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1])) return at;
	}
	return -1;
}

/** Recent searches first, then subjects that come with the app, then Pinterest's words. */
export function suggestions(typed: string, recent: readonly string[], online: readonly string[] = []): string[] {
	const term = fold(typed);
	if (term === '') return [];
	const seen = new Set([term]);
	const local = [...recent, ...TOPICS.map((t) => topicWords(t.name))].filter((w) => matchAt(w, term) >= 0);
	return [...local, ...online].filter((w) => !seen.has(fold(w)) && seen.add(fold(w))).slice(0, MAX_SUGGESTIONS);
}

/** Splits a suggestion so that what the user has not typed can be made heavier. */
export function marked(words: string, typed: string): { text: string; strong: boolean }[] {
	const term = fold(typed);
	const at = term === '' ? -1 : matchAt(words, term);
	if (at < 0 || words.toLowerCase().length !== words.length) return [{ text: words, strong: true }];
	return [
		{ text: words.slice(0, at), strong: true },
		{ text: words.slice(at, at + term.length), strong: false },
		{ text: words.slice(at + term.length), strong: true }
	].filter((p) => p.text !== '');
}

/** Shorter searches for when nothing was found. */
export function fewerWords(q: string): string[] {
	const words = q.trim().split(/\s+/);
	if (words.length < 2) return [];
	const n = words.length;
	const tries = n === 2 ? [words[1], words[0]] : [words.slice(0, -1).join(' '), words.slice(1).join(' '), words.slice(-1)[0]];
	return [...new Set(tries)].filter((w) => w.length > 2);
}
