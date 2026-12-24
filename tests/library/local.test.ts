import { beforeAll, expect, test } from 'vitest';
import { library } from '../../src/lib/data/library.svelte.ts';
import { loadData } from '../../src/lib/data/load.ts';
import { loadLanguage, useLanguage } from '../../src/lib/i18n/index.svelte.ts';
import { fakes } from '../../src/lib/native/fake/index.ts';
import { groupByDay } from '../../src/routes/library/parts/days.ts';
import { collectionHref, collectionId, freeName, nameProblem, pinCount, searchLibrary } from '../../src/routes/library/parts/local.ts';
import { idOf, samplePin, seedOf } from './seed.ts';

beforeAll(async () => {
	(globalThis as { __pinfoldSeed?: unknown }).__pinfoldSeed = seedOf({
		pins: 10,
		collections: [['Kitchen', [1]], ['kitchen 2', []], ['Café tables', [2]]],
		change: (n) => (n === 3 ? { title: 'Crème brûlée', description: 'With SUGAR on top', author: { username: 'ann_k', name: 'Ann', avatar: null } } : {})
	});
	fakes.reset();
	await loadData();
});

test('search finds all words in any order and place, without accents or case', () => {
	expect(searchLibrary('sugar creme').pins.map((p) => p.id)).toEqual([idOf(3)]);
	expect(searchLibrary('ann_k').pins.map((p) => p.id)).toEqual([idOf(3)]);
	expect(searchLibrary('CAFE').collections.map((c) => c.name)).toEqual(['Café tables']);
	expect(searchLibrary('sugar submarine').pins).toEqual([]);
	expect(searchLibrary('  ')).toEqual({ collections: [], pins: [] });
	expect(searchLibrary('tulips').pins.map((p) => p.id)).toEqual([1, 4, 9].map(idOf));
});

test('names: empty and taken ones are refused, a free one is offered', () => {
	expect(nameProblem(' ')).toMatch(/name/);
	expect(nameProblem('KITCHEN ')).toMatch(/already/);
	expect(nameProblem('Kitchen', library.collections.find((c) => c.name === 'Kitchen')!.id)).toBeNull();
	expect(freeName('Kitchen')).toBe('Kitchen 3');
	expect(freeName('Garden')).toBe('Garden');
	expect(freeName('x'.repeat(100))).toHaveLength(100);
});

test('a collection from a file cannot hide behind a page of the library', () => {
	for (const id of ['all', 'recent', 'search', 'abc-1']) {
		const param = collectionHref(id).replace('/library/', '');
		expect(collectionId(param)).toBe(id);
		expect(['all', 'recent', 'search']).not.toContain(param);
	}
});

test('counts', () => {
	expect([0, 1, 2, 1234].map(pinCount)).toEqual(['No pictures', '1 picture', '2 pictures', '1,234 pictures']);
});

test('history is split into days, then months, and keeps every entry in order', () => {
	const now = new Date(2026, 11, 23, 15);
	const at = (...d: [number, number, number, number?]) => new Date(...d).getTime();
	const times = [
		at(2026, 11, 23, 14), at(2026, 11, 23), at(2026, 11, 22, 23), at(2026, 11, 20), at(2026, 10, 24),
		at(2026, 10, 23, 23), at(2026, 10, 2), at(2026, 9, 5), at(2025, 9, 5)
	];
	const entries = times.map((t, i) => ({ at: t, pin: samplePin(i) }));
	const days = groupByDay(entries, now);
	expect(days.map((d) => [d.name, d.entries.length])).toEqual([
		['Today', 2], ['Yesterday', 1], ['Sunday, December 20', 1], ['Tuesday, November 24', 1],
		['Earlier in November 2026', 2], ['October 2026', 1], ['October 2025', 1]
	]);
	expect(days.flatMap((d) => d.entries)).toEqual(entries);
	expect(new Set(days.map((d) => d.key)).size).toBe(days.length);
});

test('recently viewed: months follow the calendar of the language', async () => {
	const pin = samplePin(1);
	const at = (month: number, day: number) => ({ at: new Date(2026, month, day, 12).getTime(), pin });
	useLanguage(await loadLanguage('fa', ['fa-IR']));
	// Mehr 1405 runs from September 23 to October 22.
	const days = groupByDay([at(9, 20), at(8, 25), at(8, 20)], new Date(2026, 11, 24, 12));
	useLanguage(await loadLanguage('en', ['en-US']));
	expect(days.map((d) => d.entries.length)).toEqual([2, 1]);
});
