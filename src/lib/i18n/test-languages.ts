import type { Catalog, Language } from './index.svelte.ts';

// Two languages for tests, made from the English texts. Builds that ship do not contain this file.

const ACCENTS: Record<string, string> = {
	a: 'á', b: 'ƀ', c: 'ç', d: 'ð', e: 'é', f: 'ƒ', g: 'ĝ', h: 'ĥ', i: 'í', j: 'ĵ', k: 'ķ', l: 'ļ', m: 'ɱ',
	n: 'ñ', o: 'ó', p: 'þ', q: 'ɋ', r: 'ŕ', s: 'š', t: 'ţ', u: 'ú', v: 'ṽ', w: 'ŵ', x: 'ẋ', y: 'ý', z: 'ž',
	A: 'Å', B: 'Ɓ', C: 'Ç', D: 'Ð', E: 'É', F: 'Ƒ', G: 'Ĝ', H: 'Ĥ', I: 'Î', J: 'Ĵ', K: 'Ķ', L: 'Ļ', M: 'Ṁ',
	N: 'Ñ', O: 'Ö', P: 'Þ', Q: 'Ɋ', R: 'Ŕ', S: 'Š', T: 'Ţ', U: 'Û', V: 'Ṽ', W: 'Ŵ', X: 'Ẋ', Y: 'Ý', Z: 'Ž'
};

/** About 40% longer, with an accent on every letter, in brackets: a cut end shows. */
const stretch = (words: string) =>
	words.replace(/[a-z]/gi, (c) => (/[aeiou]/.test(c) ? ACCENTS[c] + ACCENTS[c] : ACCENTS[c]));
/** Every word reads from right to left, as Android's own test language does it. */
const mirror = (words: string) => words.replace(/[a-z][a-z’'.-]*[a-z]|[a-z]/gi, (w) => `\u202e${w}\u202c`);

const outsidePlaces = (text: string, change: (words: string) => string) =>
	text.split(/(\{\w+\})/).map((part, i) => (i % 2 === 1 ? part : change(part))).join('');

function each(catalog: Catalog, change: (text: string) => string): Catalog {
	return Object.fromEntries(
		Object.entries(catalog).map(([key, text]) => [
			key,
			typeof text === 'object'
				? Object.fromEntries(Object.entries(text).map(([form, words]) => [form, change(words)]))
				: change(text ?? '')
		])
	);
}

/** Dates and numbers come in Greek and Arabic letters, so Latin letters on a screen are words outside the catalog. */
export function testLanguage(code: string, english: Catalog): Language | null {
	if (code === 'en-XA') {
		return {
			code, locale: 'el', rtl: false, marked: true,
			catalog: each(english, (text) => `[${outsidePlaces(text, stretch)}]`)
		};
	}
	if (code === 'ar-XB') {
		return { code, locale: 'ar-EG', rtl: true, marked: true, catalog: each(english, (text) => outsidePlaces(text, mirror)) };
	}
	return null;
}
