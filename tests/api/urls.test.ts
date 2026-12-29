import { afterEach, expect, test, vi } from 'vitest';
import type { ImageSet } from '../../src/lib/api/types.ts';
import {
	canonicalImageUrl, cleanLink, originalGuess, parsePinterestLink, pickImage, safeColor, safeLink, videoFiles, type PinterestTarget
} from '../../src/lib/api/urls.ts';
import { LOOK_AROUND, TOPICS, topicSearches, topicsOfDay } from '../../src/lib/data/topics.ts';

afterEach(() => vi.unstubAllGlobals());

const at = (size: string, w: number) => ({ url: `https://i.pinimg.com/${size}/a/b/c.jpg`, w, h: w });
const SET: ImageSet = { sizes: [at('236x', 236), at('474x', 474), at('736x', 736)], original: at('originals', 1200) };

test('pickImage takes the smallest that is large enough', () => {
	const w = (css: number, dpr: number, use: 'tile' | 'detail' | 'full', less = false) => pickImage(SET, css, dpr, use, less).w;
	expect(w(170, 1, 'tile')).toBe(236);
	expect(w(170, 2.75, 'tile')).toBe(474);
	expect(w(360, 3, 'detail')).toBe(736);
	expect(w(360, 3, 'full')).toBe(1200);
	expect(w(170, 3, 'tile', true)).toBe(236);
	expect(w(360, 3, 'detail', true)).toBe(474);
	expect(w(360, 3, 'full', true)).toBe(736);
	expect(w(NaN, 1, 'tile')).toBe(736);
});

test('a video that is only listed as a stream is looked for as a file, beside it and nowhere else', () => {
	const video = (url: string, type: 'mp4' | 'hls') => ({ url, type, durationMs: 1, w: 1, h: 1 });
	const at = 'https://v1.pinimg.com/videos/iht';
	expect(videoFiles(video(`${at}/hls/v2/97/0f/aa/970f.m3u8`, 'hls'))).toEqual([
		`${at}/expMp4/v2/97/0f/aa/970f_720w.mp4`, `${at}/720p/v2/97/0f/aa/970f.mp4`
	]);
	expect(videoFiles(video(`${at}/hls/cc/83/cc83_v2.m3u8`, 'hls'))).toEqual([
		`${at}/expMp4/cc/83/cc83_720w.mp4`, `${at}/720p/cc/83/cc83.mp4`, `${at}/expMp4/cc/83/cc83_v2_720w.mp4`, `${at}/720p/cc/83/cc83_v2.mp4`
	]);
	expect(videoFiles(video(`${at}/720p/a/b.mp4`, 'mp4'))).toEqual([`${at}/720p/a/b.mp4`]);
	expect(videoFiles(video('https://v1.pinimg.com/other/b.m3u8', 'hls'))).toEqual([]);
	expect(videoFiles(video('https://evil.example/videos/iht/hls/b.m3u8', 'hls'))).toEqual([]);
	expect(videoFiles(null)).toEqual([]);
});

test('an original that is HEIC is never shown, because no WebView can', () => {
	const at = (size: string, w: number, type = 'jpg') => ({ url: `https://i.pinimg.com/${size}/c6/50/ca/a.${type}`, w, h: w });
	const heic = at('originals', 2947, 'heic');
	const set = { sizes: [at('474x', 474), at('236x', 236), at('736x', 736), heic], original: heic };
	for (const use of ['detail', 'full'] as const) expect(pickImage(set, 393, 2.75, use, false).w).toBe(736);
	expect(pickImage({ sizes: [heic], original: heic }, 393, 2.75, 'detail', false).w).toBe(2947);
});

test('pickImage and originalGuess with migrated pins', () => {
	const old: ImageSet = { sizes: [at('236x', 0), at('736x', 0)], original: null };
	expect(pickImage(old, 170, 1, 'tile', false).url).toContain('/236x/');
	expect(pickImage(old, 170, 3, 'tile', false).url).toContain('/736x/');
	expect(originalGuess(old)).toBe('https://i.pinimg.com/originals/a/b/c.jpg');
	expect(originalGuess(SET)).toBe(SET.original!.url);
	expect(originalGuess({ sizes: [at('custom', 5)], original: null })).toBeNull();
	expect(pickImage({ sizes: [], original: null }, 100, 1, 'tile', false).url).toBe('');
});

test('works on WebView 111, which has no URL.canParse', () => {
	vi.stubGlobal('URL', class extends URL { static canParse = undefined as never; });
	expect(canonicalImageUrl('http://i.pinimg.com/736x/a.jpg')).toBe('https://i.pinimg.com/736x/a.jpg');
	expect(safeLink('https://example.com')).toBe('https://example.com/');
	expect(safeLink('nonsense')).toBeNull();
});

test('safeColor', () => {
	expect(safeColor('#AbCdEf')).toBe('#abcdef');
	for (const bad of ['red', '#fff', '#12345g', '#123456;', '#123456\n', 'red;background-image:url(https://evil.example)', null, 5]) {
		expect(safeColor(bad)).toBe('#808080');
	}
});

test.each([
	'https://localhost/_capacitor_http_interceptor_?u=https://evil.example', 'https://localhost./', 'https://a.localhost/',
	'http://LOCALHOST:80/', 'http://127.0.0.1/', 'http://127.1/', 'http://2130706433/', 'http://0x7f000001/',
	'http://0177.0.0.1/', 'http://127.0.0.1./', 'http://192.168.1.1/', 'http://8.8.8.8/', 'http://[::1]/',
	'http://[::ffff:127.0.0.1]/', 'http://router/', 'http://nas.local/', 'http://nas.lan./', 'http://x.internal/',
	'http://x.home.arpa/', 'https://user:pw@example.com/', 'https://example.com@localhost/', 'http://１２７.0.0.1/',
	'javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', 'file:///etc/hosts', 'intent://x#Intent;end',
	'content://a/b', 'pinfold://import/a', 'blob:https://example.com/a', '//example.com/', '/pin/1', 'example.com', '', ' ',
	`https://example.com/${'a'.repeat(5000)}`, null, undefined, 7, {}
])('safeLink refuses %s', (raw) => {
	expect(safeLink(raw)).toBeNull();
});

test('safeLink keeps ordinary links', () => {
	expect(safeLink(' HTTP://Example.com/a?b=c#d ')).toBe('http://example.com/a?b=c#d');
	expect(safeLink('https://mylocal.shop/x')).toBe('https://mylocal.shop/x');
	expect(safeLink('https://bücher.example.org/')).toBe('https://xn--bcher-kva.example.org/');
});

test('cleanLink removes tracking and nothing else', () => {
	expect(cleanLink('https://a.com/p?utm_source=x&id=5&UTM_Medium=y&fbclid=z&epik=1#top')).toBe('https://a.com/p?id=5#top');
	expect(cleanLink('https://a.com/p?gclid=1')).toBe('https://a.com/p');
	expect(cleanLink('https://a.com/p?q=a%20b&c&utm%5Fsource=x')).toBe('https://a.com/p?q=a%20b&c');
	const untouched = 'https://a.com/p?q=a%20b&support=1&ref=2';
	expect(cleanLink(untouched)).toBe(untouched);
	expect(cleanLink('not a link')).toBe('not a link');
});

const OPAQUE = 'e1_AfqPShxisMQZ6ysjvahN--12345';
const pin = (id: string): PinterestTarget => ({ kind: 'pin', id });
const bob: PinterestTarget = { kind: 'profile', username: 'bob' };
const cats: PinterestTarget = { kind: 'board', username: 'bob', slug: 'cats' };
test.each<[string, PinterestTarget | null]>([
	['https://www.pinterest.com/pin/1234567/', pin('1234567')],
	['https://www.pinterest.com/pin/some-title--1234567/', pin('1234567')],
	['https://www.pinterest.com/pin/1234567/sent/?invite_code=a&sender=2', pin('1234567')],
	[`https://www.pinterest.com/pin/${OPAQUE}/`, pin(OPAQUE)],
	[`https://www.pinterest.com/pin/a-title--${OPAQUE}/`, pin(OPAQUE)],
	['https://www.pinterest.com/pin/create/button/?url=x', null],
	['https://www.pinterest.com/pin/123abc/', null],
	['https://www.pinterest.com/pin/', null],
	['https://in.pinterest.com/bob/', bob],
	['pinterest.com.au/bob', bob],
	['https://pinterest.co.kr/bob', bob],
	['http://pinterest.de/bob?x=1', bob],
	['https://www.pinterest.com/bob/_created/', bob],
	['https://www.pinterest.com/bob/_saved', bob],
	['https://www.pinterest.com/bob/pins/', bob],
	['https://www.pinterest.com/bob/cats/', cats],
	['https://www.pinterest.com/bob/cats/a-section/', cats],
	['Look (https://pinterest.com/bob/cats).', cats],
	['https://www.pinterest.com/bob/mes-id%C3%A9es/', { kind: 'board', username: 'bob', slug: 'mes-idées' }],
	['https://www.pinterest.com/search/pins/?q=blue+cats%20x&rs=typed', { kind: 'search', query: 'blue cats x' }],
	['https://www.pinterest.com/search/boards/?q=cups', { kind: 'search', query: 'cups', type: 'boards' }],
	['https://www.pinterest.com/search/users/?q=cups&rs=x', { kind: 'search', query: 'cups', type: 'people' }],
	['https://www.pinterest.com/search/videos/?q=cups', { kind: 'search', query: 'cups', type: 'videos' }],
	['https://www.pinterest.com/search/my_pins/?q=cups', { kind: 'search', query: 'cups' }],
	['https://www.pinterest.com/search/pins/', null],
	['https://www.pinterest.com/ideas/cottage-garden/912345678901/', { kind: 'search', query: 'cottage garden' }],
	['https://www.pinterest.com/ideas/', null],
	['Check this out! https://pin.it/2KvHxAb', { kind: 'short', url: 'https://pin.it/2KvHxAb' }],
	['https://pin.it/', null],
	['https://www.pinterest.com/settings/', null],
	['https://www.pinterest.com/', null],
	['https://help.pinterest.com/en/article/x', null],
	['https://notpinterest.com/bob', null],
	['https://pinterest.com.evil.example/bob', null],
	['https://evil.example/pinterest.com/bob', null],
	['https://evil.example/?u=https://pinterest.com/bob', null],
	['https://pinterest.com@evil.example/bob', null],
	['https://www.pinterest.com/a%2Fb/c', null],
	['cottage garden', null],
	['', null]
])('parsePinterestLink %s', (text, target) => {
	expect(parsePinterestLink(text)).toEqual(target);
});

test('bundled topics', () => {
	expect(TOPICS).toHaveLength(24);
	expect(LOOK_AROUND).toHaveLength(12);
	expect(new Set(TOPICS.map((t) => t.name)).size).toBe(24);
	for (const t of TOPICS) if (t.id !== null) expect(t.id).toMatch(/^\d+$/);
	const day = (d: number) => topicsOfDay(new Date(2026, 11, d));
	expect(topicsOfDay(new Date(2026, 11, 23, 23, 59))).toEqual(day(23));
	const week = Array.from({ length: 7 }, (_, i) => day(i + 1));
	expect(week.every((topics) => topics.length === 3 && topics.every(Boolean))).toBe(true);
	expect(new Set(week.map((topics) => topics.map((t) => t.name).join())).size).toBe(7);
});

test('hairstyles can be chosen, as European and Asian ones, but nobody gets them unasked', () => {
	expect(TOPICS.map((t) => t.name)).toContain('hairstyles');
	expect(topicSearches('hairstyles')).toEqual(['european hairstyles', 'asian hairstyles']);
	for (let d = 1; d <= 7; d++) expect(topicsOfDay(new Date(2026, 11, d)).map((t) => t.name)).not.toContain('hairstyles');
});
