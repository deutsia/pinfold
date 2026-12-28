import english from '../../languages/en.json';
import type { Key, Places } from './keys.ts';

export type { Key, Places } from './keys.ts';

type Form = Intl.LDMLPluralRule;
type Text = string | ({ description?: string } & Partial<Record<Form, string>>);
/** The texts of one language, as in src/languages. What a language lacks is shown in English. */
export type Catalog = Readonly<Record<string, Text | undefined>>;

export interface Language {
	/** Goes into the lang of the document. */
	code: string;
	/** For numbers, dates and lists: the region the phone is set to, when it speaks this language. */
	locale: string;
	catalog: Catalog;
	rtl: boolean;
	/** Marks every value put into a text, so that the tests can tell it from words that nobody can translate. */
	marked?: boolean;
}

/** A number that is shown in its own way, such as with one digit after the point. */
export interface Formatted {
	value: number;
	as: Intl.NumberFormatOptions;
}
export type Value = string | number | Formatted;
type Values<K extends Key> = [Places[K]] extends [never] ? [] : [values: Record<Places[K], Value>];

const ENGLISH: Language = { code: 'en', locale: 'en', catalog: english, rtl: false };
const RTL = new Set(['ar', 'arc', 'ckb', 'dv', 'fa', 'he', 'iw', 'ks', 'ps', 'sd', 'ug', 'ur', 'yi']);
const RTL_LETTER = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

/** One file for each language. Only the one in use is loaded, from the app itself. */
const FILES: Partial<Record<string, () => Promise<{ default: Catalog }>>> = import.meta.glob<{ default: Catalog }>(['../../languages/*.json', '!../../languages/en.json']);

let current = $state.raw(ENGLISH);

/** What is shown now. Everything that reads a text through this file follows when it changes. */
export const language = {
	get code() {
		return current.code;
	},
	get rtl() {
		return current.rtl;
	}
};

const primary = (tag: string) => tag.toLowerCase().split('-')[0];

/** @param locales the phone's languages, the one it prefers first */
export async function loadLanguage(code: string, locales: readonly string[]): Promise<Language> {
	if (__PINFOLD_FAKES__) {
		const test = (await import('./test-languages.ts')).testLanguage(code, english);
		if (test) return test;
	}
	const load = FILES[`../../languages/${code}.json`];
	const known = load ? code : 'en';
	const rtl = RTL.has(primary(known));
	const locale = locales.find((l) => primary(l) === primary(known) && supported(l)) ?? known;
	return { code: known, locale, catalog: load ? (await load()).default : english, rtl };
}

function supported(tag: string): boolean {
	try {
		return Intl.NumberFormat.supportedLocalesOf(tag).length > 0;
	} catch {
		return false;
	}
}

export function useLanguage(next: Language): void {
	current = next;
	if (typeof document === 'undefined') return;
	document.documentElement.lang = next.code;
	document.documentElement.dir = next.rtl ? 'rtl' : 'ltr';
}

// Making one of these is slow, using it is not.
const made = new Map<string, unknown>();
function kept<T>(kind: string, options: object, make: (locale: string) => T, locale = current.locale): T {
	const key = `${kind} ${locale} ${JSON.stringify(options)}`;
	const old = made.get(key) as T | undefined;
	if (old !== undefined) return old;
	const fresh = make(locale);
	made.set(key, fresh);
	return fresh;
}

export const number = (n: number, options: Intl.NumberFormatOptions = {}): string =>
	kept('number', options, (l) => new Intl.NumberFormat(l, options)).format(n);
/** Chromium has no dates in Burmese and would write "2026 M12". These are the words of Unicode, in its order. */
const DATES: Partial<Record<string, { months: string[]; days: string[] }>> = {
	my: {
		months: ['ဇန်နဝါရီ', 'ဖေဖော်ဝါရီ', 'မတ်', 'ဧပြီ', 'မေ', 'ဇွန်', 'ဇူလိုင်', 'ဩဂုတ်', 'စက်တင်ဘာ', 'အောက်တိုဘာ', 'နိုဝင်ဘာ', 'ဒီဇင်ဘာ'],
		days: ['တနင်္ဂနွေ', 'တနင်္လာ', 'အင်္ဂါ', 'ဗုဒ္ဓဟူး', 'ကြာသပတေး', 'သောကြာ', 'စနေ']
	}
};
export interface DateParts { weekday?: 'long'; day?: 'numeric'; month: 'long'; year?: 'numeric' }
export function date(d: Date | number, options: DateParts): string {
	const words = DATES[primary(current.locale)];
	if (!words || Intl.DateTimeFormat.supportedLocalesOf(current.locale).length > 0)
		return kept('date', options, (l) => new Intl.DateTimeFormat(l, options)).format(d);
	const at = new Date(d);
	return [
		options.year && number(at.getFullYear(), { useGrouping: false }),
		words.months[at.getMonth()],
		options.day && number(at.getDate()),
		options.weekday && words.days[at.getDay()]
	].filter(Boolean).join(' ');
}
/** "a, b and c" */
export const list = (items: readonly string[], options: Intl.ListFormatOptions = {}): string =>
	kept('list', options, (l) => new Intl.ListFormat(l, options)).format(items.map(isolated));
const COMMAS: Partial<Record<string, string>> = { ar: '، ', fa: '، ', ja: '、', my: '၊ ', zh: '、' };
/** "a, b, c", for facts beside each other. Intl puts "and" or nothing at all between them in some languages. */
export const facts = (items: readonly string[]): string => items.map(isolated).join(COMMAS[primary(current.code)] ?? ', ');
export function upperFirst(text: string): string {
	const [first = ''] = text;
	return first.toLocaleUpperCase(current.locale) + text.slice(first.length);
}

// Unicode's "first strong isolate" and "pop directional isolate".
const [APART, TOGETHER] = [String.fromCharCode(0x2068), String.fromCharCode(0x2069)];
/** Keeps a name written in the other direction from moving the words around it. */
const isolated = (text: string) => (current.rtl || current.marked || RTL_LETTER.test(text) ? APART + text + TOGETHER : text);
/** For texts that leave the page or are stored. */
export const plain = (text: string): string => text.replaceAll(APART, '').replaceAll(TOGETHER, '');

function shown(value: Value): string {
	if (typeof value === 'string') return isolated(value);
	return typeof value === 'number' ? number(value) : number(value.value, value.as);
}

function form(count: Value | undefined, locale: string): Form {
	if (count === undefined || typeof count === 'string') return 'other';
	const [n, options] = typeof count === 'number' ? [count, {}] : [count.value, count.as];
	return kept('plural', options, (l) => new Intl.PluralRules(l, options), locale).select(n);
}

function pick(text: Text | undefined, count: Value | undefined, locale: string): string | undefined {
	// A translation that is not there yet can also be an empty text.
	return (typeof text === 'object' ? text[form(count, locale)] || text.other : text) || undefined;
}

function find(key: Key, values: Partial<Record<string, Value>>): string {
	return pick(current.catalog[key], values.count, current.locale) ?? pick((english as Catalog)[key], values.count, 'en') ?? key;
}

/** The text in the user's language. `count` decides between singular and plural, and numbers are written as is usual there. */
export function t<K extends Key>(key: K, ...[values]: Values<K>): string {
	const given: Partial<Record<string, Value>> = values ?? {};
	return find(key, given).replace(/\{(\w+)\}/g, (all, place: string) => {
		const value = given[place];
		return value === undefined ? all : shown(value);
	});
}

/** For a text with links or bold words inside: its pieces in the order of the language. `place` names the value that goes there. */
export function pieces<K extends Key>(key: K): ({ text: string; place?: undefined } | { place: Places[K]; text?: undefined })[] {
	return find(key, {})
		.split(/(\{\w+\})/)
		.filter((part) => part !== '')
		.map((part) => (/^\{\w+\}$/.test(part) ? { place: part.slice(1, -1) as Places[K] } : { text: part }));
}

/** Whole sentences, one after the other. Empty ones are left out. */
export function sentences(...all: string[]): string {
	const [start = '', ...rest] = all.filter(Boolean);
	// Not through t(): these are whole texts already, not names to keep apart.
	return rest.reduce(
		(first, second) => find('all.sentences', {}).replace(/\{(first|second)\}/g, (_, place) => (place === 'first' ? first : second)),
		start
	);
}
