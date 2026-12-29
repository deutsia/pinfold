import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { looksLikeAddress, lookUpShortLink, pastedLink } from '../../src/lib/feed/links.ts';
import { resultsPath } from '../../src/lib/paths.ts';
import { OnlineSuggestions } from '../../src/lib/feed/online.svelte.ts';
import { fewerWords, marked, suggestions } from '../../src/lib/feed/words.ts';
import { fakes } from '../../src/lib/native/fake/index.ts';

beforeEach(() => fakes.reset());
afterEach(() => vi.useRealTimers());

test('suggestions: recent searches, then subjects, then online words, each once', () => {
	expect(suggestions('cer', ['blue ceramics', 'soccer', 'Ceramics'], ['ceramics', 'cereal'])).toEqual([
		'blue ceramics', 'Ceramics', 'cereal'
	]);
	expect(suggestions(' Nature ', ['nature'])).toEqual([]);
	expect(suggestions('', ['a'])).toEqual([]);
	expect(suggestions('w', Array.from({ length: 20 }, (_, i) => `w${i}`))).toHaveLength(8);
});

test('only what was not typed is heavier', () => {
	expect(marked('Ceramic vases', 'cera')).toEqual([{ text: 'Cera', strong: false }, { text: 'mic vases', strong: true }]);
	expect(marked('blue vases', 'VAS').map((p) => p.text)).toEqual(['blue ', 'vas', 'es']);
	expect(marked('other', 'vas')).toEqual([{ text: 'other', strong: true }]);
});

test('shorter searches', () => {
	expect(fewerWords('blue ceramic vase')).toEqual(['blue ceramic', 'ceramic vase', 'vase']);
	expect(fewerWords('red vase')).toEqual(['vase', 'red']);
	expect(fewerWords('vase')).toEqual([]);
});

test.each([
	['https://www.pinterest.com/pin/123/', 'Open this picture', '/pin/123'],
	['Look: https://pinterest.de/ann/nice-things/', 'Open this board', '/board/ann/nice-things'],
	['pinterest.com/ann', 'Open this profile', '/person/ann'],
	['https://www.pinterest.com/search/pins/?q=red%20vase', 'Search for “red vase”', '/search/results?q=red%20vase&type=pins'],
	['https://www.pinterest.com/search/boards/?q=cups', 'Search for “cups”', '/search/results?q=cups&type=boards'],
	['pinfold://import/abc123', 'Open this shared collection', '/import?code=abc123']
])('%s', (text, title, href) => expect(pastedLink(text)).toMatchObject({ kind: 'open', title, href }));

test('words stay words, and other addresses are not sent while typing', () => {
	for (const t of ['vases', 'st. ives', 'black/white', 'https://example.com/a']) expect(pastedLink(t)).toBeNull();
	expect(['https://a', 'www.a', 'a.com/b', 'Look: pinfold.deutsia.com/#abc'].every(looksLikeAddress)).toBe(true);
	expect(['st. ives', 'black/white', 'vases'].some(looksLikeAddress)).toBe(false);
	expect(resultsPath('a&b \ud800')).toBe('/search/results?q=a%26b%20%EF%BF%BD&type=pins');
});

test('a short link asks first, then follows one step', async () => {
	expect(pastedLink('https://pin.it/abc')).toMatchObject({ kind: 'short', url: 'https://pin.it/abc' });
	expect(fakes.router.requests).toHaveLength(0);
	expect(await lookUpShortLink('https://pin.it/abc')).toBe('/pin/23292123068924021');
	fakes.router.reply = { status: 302, location: 'https://evil.example/pin/1' };
	expect(await lookUpShortLink('https://pin.it/abc')).toBeNull();
	fakes.router.failWith = 'ROUTE_DOWN';
	await expect(lookUpShortLink('https://pin.it/abc')).rejects.toMatchObject({ kind: 'route-down' });
	fakes.router.failWith = null;
	fakes.router.reply = { status: 429 };
	await expect(lookUpShortLink('https://pin.it/abc')).rejects.toMatchObject({ kind: 'refused' });
});

test('online suggestions wait for a pause, need two letters, and drop late answers', async () => {
	vi.useFakeTimers();
	const online = new OnlineSuggestions();
	for (const t of ['c', 'ce', 'cer']) {
		online.ask(t);
		await vi.advanceTimersByTimeAsync(100);
	}
	expect(fakes.router.requests).toHaveLength(0);
	await vi.advanceTimersByTimeAsync(400);
	expect(fakes.router.requests).toHaveLength(1);
	expect(online.words.length).toBeGreaterThan(0);

	online.clear();
	fakes.router.delayMs = 500;
	online.ask('dogs');
	await vi.advanceTimersByTimeAsync(400);
	online.clear();
	await vi.advanceTimersByTimeAsync(1000);
	expect(online.words).toEqual([]);

	fakes.router.delayMs = 0;
	fakes.router.failWith = 'TIMEOUT';
	online.ask('birds');
	await vi.advanceTimersByTimeAsync(400);
	expect(online.words).toEqual([]);
});
