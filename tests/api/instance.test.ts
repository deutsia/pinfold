import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as api from '../../src/lib/api/index.ts';
import { fakes } from '../../src/lib/native/fake/index.ts';
import { Router } from '../../src/lib/native/index.ts';
import { health } from '../../src/lib/instance-health.svelte.ts';
import { answer, failureOf, kindOf, sent, text } from './helpers.ts';

const HASH = '207b17b09352c73c4086bcc1c0d3a453';
const URL_ORIGINAL = `https://i.pinimg.com/originals/20/7b/17/${HASH}.webp`;
const page = (inner: string) => `<html><body><div class='img-container'>${inner}</div></body></html>`;
const result = (src: string, more = '') => `<div class='img-result'><a href='/x'><img loading='lazy' src='${src}'>${more}</a></div>`;

beforeEach(async () => {
	fakes.reset();
	health.forget();
	// The pause before the second try takes no real time.
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
	vi.setTimerTickMode('nextTimerAsync');
	await Router.setRoute({ config: { mode: 'instance', base: 'https://b.example/sub/', images: 'query' } });
});

afterEach(() => void vi.useRealTimers());

test('the recorded pages', async () => {
	const first = await api.searchPins('a & b');
	expect(sent().kind).toBe('instance-search');
	expect(sent().url.href).toBe('https://b.example/sub/search.php?q=a+%26+b');
	expect(first.items).toHaveLength(3);
	expect(first.items[0]).toEqual({
		id: `img_${HASH}`, title: '', description: '', alt: '',
		image: { sizes: [{ url: URL_ORIGINAL, w: 0, h: 0 }], original: { url: URL_ORIGINAL, w: 0, h: 0 } },
		slides: [], gif: null, video: null, color: '#808080', link: null, board: null,
		author: { username: 'example_user', name: 'Example User', avatar: null },
		createdAt: null, aiMarked: false, shopping: false, tags: []
	});
	const second = await api.searchPins('a & b', { cursor: first.next });
	expect(Object.fromEntries(sent().url.searchParams)).toEqual({
		q: 'a & b', bookmark: 'BOOKMARK_PLACEHOLDER', csrftoken: 'CSRF_PLACEHOLDER'
	});
	expect(second.items).toHaveLength(3);
	expect(second.items[0].id).not.toBe(first.items[0].id);
});

test.each([
	`/image_proxy.php?url=${URL_ORIGINAL}`,
	`/image_proxy.php?url=${encodeURIComponent(URL_ORIGINAL)}`,
	`https://other.example/image_proxy.php?a=1&amp;url=${encodeURIComponent(URL_ORIGINAL)}`,
	`i.pinimg.com/originals/20/7b/17/${HASH}.webp`,
	`/i.pinimg.com/originals/20/7b/17/${HASH}.webp`,
	`https:&#47;&#x2f;i.pinimg.com/originals/20/7b/17/${HASH}.webp`
])('picture address %s', async (src) => {
	answer(page(result(src)));
	expect((await api.searchPins('a')).items[0].image.sizes[0].url).toBe(URL_ORIGINAL);
	answer(page(result(src).replaceAll("'", '"')));
	expect((await api.searchPins('a')).items).toHaveLength(1);
});

test('a hostile instance cannot name another host', async () => {
	const evil = [
		'https://evil.example/t/pinimg.com.jpg', `https://i.pinimg.com.evil.example/${HASH}.jpg`,
		`/image_proxy.php?url=https://evil.example/${HASH}.jpg`, `https://i.pinimg.com@evil.example/${HASH}.jpg`,
		`https://s.pinimg.com/${HASH}.jpg`, 'javascript:alert(1)'
	];
	answer(page(evil.map((src) => result(src)).join('') + result(URL_ORIGINAL) + result(URL_ORIGINAL)));
	expect((await api.searchPins('a')).items.map((p) => p.id)).toEqual([`img_${HASH}`]);
	answer(page(evil.map((src) => result(src)).join('')));
	expect(await kindOf(api.searchPins('a'))).toBe('unreadable');
	answer(page(result(URL_ORIGINAL, "<p><a class='uploader' href='https://evil.example/bob'>&lt;b&gt;Bob</a></p>")));
	expect((await api.searchPins('a')).items[0].author).toBeNull();
});

test('nothing found is empty; anything without result markup is refused', async () => {
	answer(page('No results found.'));
	expect(await api.searchPins('a')).toEqual({ items: [], next: null });

	const check = `<!doctype html><html><title>Checking your browser</title><script>${'img-container;'.repeat(3500)}</script></html>`;
	expect(check.length).toBeGreaterThan(48_000);
	for (const body of [check, '<html>small</html>', '', '{"error":1}']) {
		answer(body);
		expect(await kindOf(api.searchPins('a'))).toBe('refused');
	}
	for (const status of [302, 403, 404, 429, 502]) {
		answer(text('binternet_search_page1.html'), status);
		expect(await kindOf(api.searchPins('a'))).toBe('refused');
	}
});

test('a page built to stall the parser does not', async () => {
	const start = Date.now();
	for (const part of ['<img ', '<form ', "<img srcset='", '<a ', '<div ', "class='img-", 'class=', 'img-result ', '<a uploader ', '&#', "<a href='search.php?"]) {
		answer(page(`<div class=img-result><img src='${URL_ORIGINAL}'>${part.repeat(200_000)}`));
		expect((await api.searchPins('a')).items).toHaveLength(1);
		answer(part.repeat(200_000));
		await kindOf(api.searchPins('a'));
	}
	expect(Date.now() - start).toBeLessThan(4000);
});

test('what an instance cannot do is said, without a request', async () => {
	const pin = (await api.searchPins('a')).items[0];
	const before = fakes.router.requests.length;
	for (const call of [
		() => api.searchPins('a', { videosOnly: true }), () => api.searchBoards('a'), () => api.searchPeople('a'), () => api.suggest('a'), () => api.getPin('1'),
		() => api.getBoard('a', 'b'), () => api.getBoardPins('1'), () => api.getProfile('a'), () => api.getRelated({ ...pin, id: '1' })
	]) expect(await kindOf(call())).toBe('not-on-route');
	expect(fakes.router.requests).toHaveLength(before);
});

test('topics and similar pins use the instance search', async () => {
	const topic = { id: '925056443165', name: 'animals' };
	const first = await api.getTopicPins(topic);
	expect(sent()).toMatchObject({ kind: 'instance-search' });
	expect(sent().url.searchParams.get('q')).toBe('animals');
	await api.getTopicPins(topic, { cursor: first.next });
	expect(sent().url.searchParams.get('bookmark')).toBe('BOOKMARK_PLACEHOLDER');
	await api.getRelated({ ...first.items[0], tags: ['cats'] });
	expect(sent().url.searchParams.get('q')).toBe('cats');
});

test('cursors do not cross over between an instance and Pinterest', async () => {
	const { next } = await api.searchPins('a');
	await api.searchPins('a', { cursor: 'pinterest-bookmark' });
	expect(sent().url.searchParams.has('bookmark')).toBe(false);
	await Router.setRoute({ config: { mode: 'direct' }, confirmed: true });
	await api.searchPins('a', { cursor: next });
	expect(sent()).toMatchObject({ kind: 'api', options: { bookmarks: [''] } });
});

const OWN = (hash: string, w = 1080, h = 1920, alt = 'A &amp; B') => {
	const at = (size: string) => `/image_proxy.php?url=${encodeURIComponent(`https://i.pinimg.com/${size}/ab/cd/ef/${hash}.jpg`)}`;
	return `<figure><a class="image-link" href="${at('originals')}"><img src="${at('474x')}" srcset="${at('236x')} 236w, ${at('474x')} 474w, ${at('originals')} ${w}w" alt="${alt}" width="${w}" height="${h}"></a></figure>`;
};
const OTHER = 'a'.repeat(32);

test('an instance with pages of its own, such as img.securityops.co', async () => {
	const next = '<a href="search.php?view=grid&amp;q=a&amp;bookmark=THIS">Grid</a><a rel="next" href="search.php?q=a&amp;bookmark=NEXT">Next</a>';
	answer(`<html><img src="/logo.png">${OWN(HASH)}${OWN(OTHER, 0, 0, 'Pinterest image')}${OWN(HASH)}${next}</html>`);
	const { items, next: cursor } = await api.searchPins('a');
	expect(items.map((p) => p.id)).toEqual([`img_${HASH}`, `img_${OTHER}`]);
	const at = (size: string) => `https://i.pinimg.com/${size}/ab/cd/ef/${HASH}.jpg`;
	expect(items[0].alt).toBe('A & B');
	expect(items[0].image).toEqual({
		sizes: [{ url: at('474x'), w: 474, h: 843 }, { url: at('236x'), w: 236, h: 420 }, { url: at('originals'), w: 1080, h: 1920 }],
		original: { url: at('originals'), w: 1080, h: 1920 }
	});
	expect(items[1].alt).toBe('');
	expect(items[1].image.sizes[0]).toMatchObject({ w: 0, h: 0 });
	await api.searchPins('a', { cursor });
	expect(sent().url.searchParams.get('bookmark')).toBe('NEXT');

	// The last page still has links to itself.
	answer(OWN(HASH) + next.replace('rel="next"', ''));
	expect((await api.searchPins('a')).next).toBeNull();
	answer('<form class="search-form" action="search.php"><input name="q"></form>');
	expect(await api.searchPins('a')).toEqual({ items: [], next: null });
	answer(`<img src="https://evil.example/${HASH}.jpg">`);
	expect(await kindOf(api.searchPins('a'))).toBe('refused');
});

const answersInTurn = (...all: ({ status: number; body: string } | 'IO' | 'TIMEOUT' | 'ROUTE_DOWN')[]) => {
	let i = 0;
	fakes.router.handler = () => all[Math.min(i++, all.length - 1)];
};
const GOOD = { status: 200, body: text('binternet_search_page1.html') };
const BAD = { status: 502, body: '' };

test('an instance that fails once is asked again by itself', async () => {
	for (const once of [BAD, { status: 403, body: '' }, { status: 200, body: '<html>Error</html>' }, 'IO'] as const) {
		vi.advanceTimersByTime(60_000);
		answersInTurn(once, GOOD);
		const before = fakes.router.requests.length;
		expect((await api.searchPins('a')).items).toHaveLength(3);
		const asked = fakes.router.requests.slice(before);
		expect(asked).toHaveLength(2);
		expect(asked[1]).toEqual(asked[0]);
		expect(health.answers).toBe(true);
	}
});

test('one that fails twice is left alone, and Try again is locked for 5 seconds only', async () => {
	answersInTurn(BAD);
	expect(await failureOf(api.searchPins('a'))).toMatchObject({ kind: 'refused', status: 502, retryAfterMs: 5000 });
	expect(fakes.router.requests).toHaveLength(2);
	expect(health.answers).toBe(false);
	await failureOf(api.searchPins('b'));
	expect(fakes.router.requests).toHaveLength(3);
	vi.advanceTimersByTime(5100);
	answersInTurn(BAD, GOOD);
	expect((await api.searchPins('a')).items).toHaveLength(3);
});

test('of several searches at once only one is asked again, and the others follow when it is answered', async () => {
	const four = () => Promise.all(['a', 'b', 'c', 'd'].map((q) => api.searchPins(q).then(() => 'came', (e) => e.kind)));
	answersInTurn(BAD);
	expect(await four()).toEqual(Array(4).fill('refused'));
	expect(fakes.router.requests).toHaveLength(5);
	vi.advanceTimersByTime(5100);
	answersInTurn(BAD, BAD, BAD, BAD, GOOD);
	expect(await four()).toEqual(Array(4).fill('came'));
	expect(fakes.router.requests).toHaveLength(13);
});

test('when the search that is asked again is left, another one is', async () => {
	answersInTurn(BAD, BAD, GOOD);
	vi.setTimerTickMode('manual');
	const leave = new AbortController();
	const left = kindOf(api.searchPins('a', { signal: leave.signal }));
	const stays = api.searchPins('b');
	await vi.advanceTimersByTimeAsync(500);
	leave.abort();
	await vi.advanceTimersByTimeAsync(5000);
	expect(await left).toBe('cancelled');
	expect((await stays).items).toHaveLength(3);
	expect(fakes.router.requests).toHaveLength(3);
});

test('too many requests, and nobody there: no second try, and the long wait stays', async () => {
	answersInTurn({ status: 429, body: '' });
	expect(await failureOf(api.searchPins('a'))).toMatchObject({ kind: 'refused', retryAfterMs: 60_000 });
	vi.advanceTimersByTime(60_000);
	answersInTurn('ROUTE_DOWN');
	expect(await kindOf(api.searchPins('a'))).toBe('route-down');
	expect(fakes.router.requests).toHaveLength(2);
});

test('nothing is asked again after the search was left', async () => {
	answersInTurn(BAD);
	vi.setTimerTickMode('manual');
	const leave = new AbortController();
	const failed = kindOf(api.searchPins('a', { signal: leave.signal }));
	await vi.advanceTimersByTimeAsync(500);
	expect(fakes.router.requests).toHaveLength(1);
	leave.abort();
	await vi.advanceTimersByTimeAsync(5000);
	expect(await failed).toBe('cancelled');
	expect(fakes.router.requests).toHaveLength(1);
	expect(health.answers).toBe(null);
});
