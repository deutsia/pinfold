// @vitest-environment jsdom
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { checkCatalog, checkTexts, checkUse, withoutNotes } from '../../scripts/texts.mjs';
import { hardCoded } from '../../scripts/hard-coded.mjs';
import { topicFrom, topicSearches, topicTitle, topicWords } from '../../src/lib/data/topics.ts';
import {
	date, facts, language, list, loadLanguage, number, plain, sentences, t, useLanguage, type Catalog
} from '../../src/lib/i18n/index.svelte.ts';

const speak = (code: string, catalog: Catalog, rtl = false) => useLanguage({ code, locale: code, catalog, rtl });
afterEach(async () => useLanguage(await loadLanguage('en', ['en-US'])));

describe('texts', () => {
	test('English counts, writes numbers and joins lists', () => {
		expect([0, 1, 2, 1234].map((count) => t('count.pins', { count }))).toEqual(['0 pictures', '1 picture', '2 pictures', '1,234 pictures']);
		expect(list(['a', 'b', 'c'])).toBe('a, b, and c');
		expect(sentences('One.', '', 'Two.')).toBe('One. Two.');
		expect(sentences()).toBe('');
	});

	test('facts beside each other are kept apart in every language', () => {
		const said = ['en', 'de', 'ru', 'ko', 'zh', 'ja'].map((code) => (speak(code, {}), facts(['A', 'B', 'C'])));
		expect(said).toEqual(['A, B, C', 'A, B, C', 'A, B, C', 'A, B, C', 'A、B、C', 'A、B、C']);
	});

	test('every plural form of a language is used, and other stands in for one that is missing', () => {
		const forms = { zero: 'zero', one: 'one', two: 'two', few: 'few {count}', many: 'many', other: 'other' };
		speak('ar', { 'count.pins': forms }, true);
		expect([0, 1, 2, 3, 11, 100].map((count) => t('count.pins', { count }).split(' ')[0])).toEqual([
			'zero', 'one', 'two', 'few', 'many', 'other'
		]);
		speak('pl', { 'count.pins': { one: 'one', few: 'few', other: 'other' } });
		expect([1, 2, 5].map((count) => t('count.pins', { count }))).toEqual(['one', 'few', 'other']);
	});

	test('what is not translated is English, with English plurals', () => {
		speak('ja', { 'count.pins': '' });
		expect([t('count.pins', { count: 1 }), t('all.cancel')]).toEqual(['1 picture', 'Cancel']);
	});

	test('names in the other direction are kept apart, and only then', () => {
		expect(t('follow.started', { name: 'Birch' })).toBe('New pictures from Birch will show up on Home');
		const mixed = t('follow.started', { name: 'مطبخ' });
		expect(mixed).toBe('New pictures from \u2068مطبخ\u2069 will show up on Home');
		expect(plain(mixed)).toBe('New pictures from مطبخ will show up on Home');
	});

	test('a place that comes twice or elsewhere in the sentence works', () => {
		speak('de', { 'follow.started': '{name}, {name}: gefolgt' });
		expect(t('follow.started', { name: '$& x' })).toBe('$& x, $& x: gefolgt');
	});

	test('the region of the phone decides how dates and numbers look, an unknown language is English', async () => {
		useLanguage(await loadLanguage('en', ['de-DE', 'en-GB']));
		expect(date(Date.UTC(2026, 10, 24, 12), { day: 'numeric', month: 'long' })).toBe('24 November');
		useLanguage(await loadLanguage('tlh', ['tlh']));
		expect([language.code, document.documentElement.lang, document.documentElement.dir]).toEqual(['en', 'en', 'ltr']);
		expect(number(1234.5)).toBe('1,234.5');
	});

	test('dates have words also where the browser lacks the language', () => {
		speak('my', {});
		const day = new Date(2026, 11, 28, 12);
		const all = () => [
			date(day, { month: 'long', year: 'numeric' }), date(day, { day: 'numeric', month: 'long' }),
			date(day, { weekday: 'long', day: 'numeric', month: 'long' }), date(day, { day: 'numeric', month: 'long', year: 'numeric' })
		];
		// Node knows Burmese, so it can tell what is right.
		const right = all();
		const lacks = vi.spyOn(Intl.DateTimeFormat, 'supportedLocalesOf').mockReturnValue([]);
		expect(all()).toEqual(right);
		expect(lacks).toHaveBeenCalled();
		lacks.mockRestore();
	});
});

test('a topic is stored under its English name and searched in the language of the user', () => {
	const stored = topicFrom('recipes');
	speak('de', { 'topic.recipes': 'Rezepte' });
	expect(topicFrom('rezepte')).toEqual(stored);
	expect([stored.name, topicWords(stored.name), topicTitle(stored.name)]).toEqual(['recipes', 'Rezepte', 'Rezepte']);
	expect(topicWords('my own words')).toBe('my own words');
});

test.each(['constructor', 'Constructor', '__proto__'])('%s is a topic like any other', (name) => {
	expect([topicWords(name), topicSearches(name), topicFrom(name)]).toEqual([name, [name], { id: null, name }]);
	expect(topicTitle(name).toLowerCase()).toBe(name.toLowerCase());
});

describe('the guard', () => {
	const english = { 'a.x': '{name} is here', 'a.y': { description: 'Note', one: '{count} pin', other: '{count} pins' } };

	test('finds what is wrong in a translation', () => {
		expect(checkCatalog('de', { 'a.x': '{name} ist da', 'a.y': { one: '{count} Pin', other: '{count} Pins' } }, english)).toEqual([]);
		expect(checkCatalog('de', { 'a.x': '{nme} ist da' }, english)).not.toEqual([]);
		expect(checkCatalog('de', { 'a.z': 'Weg' }, english)).not.toEqual([]);
		expect(checkCatalog('pl', { 'a.y': { one: '{count} pin', other: '{count} pina' } }, english)).not.toEqual([]);
		expect(withoutNotes(english)['a.y']).toEqual({ one: '{count} pin', other: '{count} pins' });
	});

	test('finds missing and unused texts', () => {
		const use = (text: string) => checkUse([{ path: 'src/a.ts', text }], ['a.x', 'a.y']);
		expect(use("t('a.x'); t('a.y')")).toEqual([]);
		expect(use("t('a.x')")).toEqual(['en.json: a.y: not used']);
		expect(use("t('a.x'); t('a.y'); t('a.gone')")).toEqual(['src/a.ts:1: not in en.json: a.gone']);
	});

	test.each([
		['a.svelte', '<p>Hello</p>'],
		['a.svelte', '<p>{ok ? "Yes, it is" : ""}</p>'],
		['a.svelte', '<button aria-label="Close"></button>'],
		['a.svelte', '<Field label="Address" />'],
		['a.svelte', '<input placeholder="Search" />'],
		['a.ts', "toast('Not saved. Try again.');"],
		['a.ts', 'const a = `Save ${n} pins`;'],
		['a.ts', "const names = { one: 'Library' };"]
	])('%s refuses %s', (path, text) => {
		expect(hardCoded(path, text)).toHaveLength(1);
	});

	test.each([
		['a.svelte', '<p class="one two">{t("a.x")}</p><!-- A note -->'],
		['a.svelte', '<Row icon="more" href="/settings/about" /><b>Pinfold</b>'],
		['a.ts', "if (e.key === 'Escape') throw new Error('This cannot be');"],
		['a.ts', "type A = 'One thing'; import x from './Some thing.ts';"]
	])('%s allows %s', (path, text) => {
		expect(hardCoded(path, text)).toEqual([]);
	});

	test('the repository passes', () => {
		expect(checkTexts(join(import.meta.dirname, '../..'))).toEqual([]);
	});
});
