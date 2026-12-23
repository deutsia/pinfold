import { beforeEach, expect, test } from 'vitest';
import * as api from '../../src/lib/api/index.ts';
import type { Pin } from '../../src/lib/api/index.ts';
import { fakes } from '../../src/lib/native/fake/index.ts';
import { Router, type RouterCode } from '../../src/lib/native/index.ts';
import { answer, answerFile, failureOf, frame, kindOf, sent } from './helpers.ts';

beforeEach(() => fakes.reset());

const OPAQUE = 'e1_AfqPShxisMQZ6ysjvahNaysJSogdhb0G4X0CJ';
const pinWith = async (change: Partial<Pin>): Promise<Pin> => ({ ...(await api.getPin('1')), ...change });

// The options column of api.md section 3.
test.each<[string, () => Promise<unknown>, string, string, object]>([
	['search', () => api.searchPins(' a&b é '), 'BaseSearchResource', '/search/pins/?q=a%26b%20%C3%A9',
		{ query: 'a&b é', scope: 'pins', field_set_key: 'unauth_react', bookmarks: [''] }],
	['videos', () => api.searchPins('a', { videosOnly: true }), 'BaseSearchResource', '/search/videos/?q=a',
		{ query: 'a', scope: 'videos', field_set_key: 'unauth_react', bookmarks: [''] }],
	['boards', () => api.searchBoards('a'), 'BaseSearchResource', '/search/boards/?q=a',
		{ query: 'a', scope: 'boards', field_set_key: 'unauth_react', bookmarks: [''] }],
	['people', () => api.searchPeople('a'), 'BaseSearchResource', '/search/users/?q=a',
		{ query: 'a', scope: 'users', field_set_key: 'unauth_react', bookmarks: [''] }],
	['suggest', () => api.suggest('cott'), 'AdvancedTypeaheadResource', '/', { term: 'cott', pin_scope: 'pins', count: 10 }],
	['pin', () => api.getPin('123'), 'PinResource', '/pin/123/', { id: '123', field_set_key: 'unauth_react_main_pin' }],
	['profile', () => api.getProfile('bob'), 'UserResource', '/bob/', { username: 'bob', field_set_key: 'unauth_profile' }],
	['profile boards', () => api.getProfileBoards('bob'), 'BoardsFeedResource', '/bob/',
		{ username: 'bob', field_set_key: 'profile_grid_item', sort: 'last_pinned_to', filter_stories: false, page_size: 25 }],
	['profile pins', () => api.getProfilePins('bob'), 'UserPinsResource', '/bob/',
		{ username: 'bob', field_set_key: 'mobile_grid_item', is_own_profile_pins: false, page_size: 25 }],
	['board', () => api.getBoard('bob', 'mes-idées'), 'BoardResource', '/bob/mes-id%C3%A9es/',
		{ username: 'bob', slug: 'mes-idées', field_set_key: 'profile_grid_item' }],
	['board pins', () => api.getBoardPins('5'), 'BoardFeedResource', '/',
		{ board_id: '5', field_set_key: 'react_grid_pin', filter_section_pins: false, page_size: 25 }],
	['sections', () => api.getBoardSections('5'), 'BoardSectionsResource', '/', { board_id: '5' }],
	['section pins', () => api.getSectionPins('6'), 'BoardSectionPinsResource', '/',
		{ section_id: '6', field_set_key: 'react_grid_pin', page_size: 25 }],
	['topic', () => api.getTopicPins({ id: '925056443165', name: 'animals' }), 'BestPinsFeedAltResource', '/',
		{ interest: '925056443165', field_set_key: 'unauth_react', add_vase: true }]
])('%s sends the documented request', async (_name, call, resource, source, options) => {
	await call();
	expect(fakes.router.requests).toHaveLength(1);
	expect(sent()).toMatchObject({ kind: 'api', resource, source });
	expect(sent().options).toEqual(options);
	expect(sent().url.href).toMatch(/^https:\/\/www\.pinterest\.com\/resource\//);
});

test('every list passes its cursor on and pages do not repeat', async () => {
	const lists: ((o: api.Opts) => Promise<api.Page<{ id?: string; username?: string }>>)[] = [
		(o) => api.searchPins('a', o), (o) => api.searchPins('a', { ...o, videosOnly: true }), (o) => api.searchBoards('a', o),
		(o) => api.getBoardPins('5', o), (o) => api.getSectionPins('6', o), (o) => api.getProfileBoards('bob', o),
		(o) => api.getProfilePins('bob', o)
	];
	for (const load of lists) {
		const first = await load({});
		expect(first.next).toBe('fake-2');
		const second = await load({ cursor: first.next });
		expect(sent().options.bookmarks).toEqual(['fake-2']);
		expect(second.next).toBe('fake-3');
		const ids = [...first.items, ...second.items].map((i) => i.id);
		expect(ids).toHaveLength(24);
		expect(new Set(ids).size).toBe(24);
	}
	expect((await api.searchPins('a', { cursor: 'fake-90' })).next).toBeNull();
	await api.searchPeople('a', { cursor: 'fake-2' });
	expect(sent().options.bookmarks).toEqual(['fake-2']);
});

test('ids Pinterest cannot answer for are never sent', async () => {
	for (const id of [OPAQUE, '', 'abc', '1/2', '1'.repeat(26), 'img_667b695efd116cfde676f18a6e4f0c6a']) {
		expect(await kindOf(api.getPin(id))).toBe('not-found');
	}
	for (const call of [api.getBoardPins, api.getBoardSections, api.getSectionPins]) {
		expect(await kindOf(call('x'))).toBe('not-found');
	}
	for (const call of [api.getProfile, api.getProfileBoards, api.getProfilePins]) {
		expect(await kindOf(call(''))).toBe('not-found');
	}
	expect(await kindOf(api.getBoard('bob', ''))).toBe('not-found');
	expect(fakes.router.requests).toHaveLength(0);
	expect(await api.suggest('  ')).toEqual([]);
	expect(fakes.router.requests).toHaveLength(0);
});

test('related: the feed for numeric ids, a search on tags or title for the others', async () => {
	const page = await api.getRelated(await pinWith({ id: '77' }), { cursor: 'fake-2' });
	expect(sent()).toMatchObject({ resource: 'RelatedPinFeedResource', source: '/pin/77/' });
	expect(sent().options).toEqual({ pin: '77', field_set_key: 'unauth_react', bookmarks: ['fake-2'] });
	expect(page.items).toHaveLength(12);

	const opaque = await pinWith({ id: OPAQUE, title: 'A title', tags: ['Blue Shutters', 'Cottage', 'Third'] });
	await api.getRelated(opaque, { cursor: 'fake-2' });
	expect(sent()).toMatchObject({
		resource: 'BaseSearchResource', options: { query: 'Blue Shutters Cottage', bookmarks: ['fake-2'] }
	});
	await api.getRelated({ ...opaque, tags: [] });
	expect(sent().options.query).toBe('A title');
	await api.getRelated({ ...opaque, tags: [], title: 'word '.repeat(500) });
	expect(sent().options.query).toBe('word '.repeat(10).trim());

	const own = (await api.searchPins('a')).items[0];
	const similar = await api.getRelated(own);
	expect(similar.items.length).toBeGreaterThan(0);
	expect(similar.items.map((p) => p.id)).not.toContain(own.id);

	const before = fakes.router.requests.length;
	const silent = { ...opaque, title: '', description: '', alt: '', tags: [], board: null };
	expect(await api.getRelated(silent)).toEqual({ items: [], next: null });
	expect([silent, opaque, own].map(api.canFindRelated)).toEqual([false, true, true]);
	expect(fakes.router.requests).toHaveLength(before);
});

test('topics: first page by id, then search by name', async () => {
	const topic = { id: '925056443165', name: 'animals' };
	const first = await api.getTopicPins(topic);
	expect(first.items).toHaveLength(2);
	const second = await api.getTopicPins(topic, { cursor: first.next });
	expect(sent()).toMatchObject({ resource: 'BaseSearchResource', options: { query: 'animals', bookmarks: [''] } });
	await api.getTopicPins(topic, { cursor: second.next });
	expect(sent().options.bookmarks).toEqual(['fake-2']);
	expect((await api.getTopicPins(topic, { cursor: 'search:fake-90' })).next).toBeNull();

	await api.getTopicPins({ id: null, name: 'cats' });
	expect(sent().options.query).toBe('cats');
	expect((await api.getTopicPins({ id: topic.id, name: '' })).next).toBeNull();
	expect(await kindOf(api.getTopicPins({ id: null, name: ' ' }))).toBe('not-found');
});

test('topics: a dead id falls back to the name, a dead connection does not', async () => {
	const topic = { id: '1', name: 'animals' };
	fakes.router.handler = ({ url }) => (url.href.includes('BestPins') ? { status: 404, body: '{"resource_response":{"error":{"code":1}}}' } : null);
	expect((await api.getTopicPins(topic)).items).toHaveLength(12);
	fakes.router.handler = ({ url }) => (url.href.includes('BestPins') ? 'ROUTE_DOWN' : null);
	expect(await kindOf(api.getTopicPins(topic))).toBe('route-down');
	expect(sent().resource).toBe('BestPinsFeedAltResource');
});

test('sections of a big board are collected over several answers', async () => {
	const section = (id: string) => ({ type: 'board_section', id, title: `Section ${id}`, pin_count: 2 });
	fakes.router.handler = ({ url }) => {
		const later = url.href.includes('bookmarks');
		return { status: 200, body: JSON.stringify(frame([section('1'), section(later ? '3' : '2')], later ? '-end-' : 'more')) };
	};
	expect((await api.getBoardSections('5')).map((s) => s.id)).toEqual(['1', '2', '3']);
	expect(fakes.router.requests).toHaveLength(2);
	fakes.router.handler = () => ({ status: 200, body: JSON.stringify(frame([section('1')], 'same')) });
	expect(await api.getBoardSections('5')).toHaveLength(1);
	expect(fakes.router.requests).toHaveLength(4);
});

test('half an emoji in a query is not an error', async () => {
	await api.searchPins('cat \ud83d');
	expect(sent().source).toBe('/search/pins/?q=cat%20%EF%BF%BD');
});

test.each<[RouterCode, api.FailureKind]>([
	['OFFLINE', 'offline'], ['ROUTE_DOWN', 'route-down'], ['TLS', 'route-down'], ['BLOCKED', 'route-blocked'],
	['INVALID_ROUTE', 'route-blocked'], ['NEEDS_CONFIRM', 'route-blocked'], ['NOT_ON_ROUTE', 'not-on-route'],
	['NOT_ALLOWED', 'refused'], ['TOO_LARGE', 'unreadable'], ['BAD_CONTENT', 'unreadable'], ['TIMEOUT', 'timeout'],
	['IO', 'timeout'], ['CANCELLED', 'cancelled']
])('router code %s becomes %s', async (code, kind) => {
	fakes.router.failWith = code;
	expect(await kindOf(api.getProfile('bob'))).toBe(kind);
	expect(await kindOf(api.searchPins('a'))).toBe(kind);
});

test('a blocked route gives route-blocked and sends nothing', async () => {
	await Router.block({ reason: 'unset' });
	expect(await kindOf(api.searchPins('a'))).toBe('route-blocked');
	expect(await kindOf(api.getPin('1'))).toBe('route-blocked');
	expect(fakes.router.requests).toHaveLength(0);
});

test.each<[string, number, string | object, api.FailureKind, boolean]>([
	['bad headers', 403, 'Invalid Resource Request', 'refused', true],
	['forbidden page', 403, '<html>Forbidden</html>', 'refused', true],
	['rate limit', 429, '', 'refused', true],
	['server error', 503, '<html>', 'refused', true],
	['redirect to login', 302, '', 'refused', false],
	['login page with 200', 200, '\n<!DOCTYPE html><html>Log in</html>', 'refused', false],
	['foreign 404 page', 404, '<html>Not found</html>', 'unreadable', false],
	['cut-off answer', 200, '{"resource_response":{"status":"succ', 'unreadable', false],
	['empty answer', 200, '', 'unreadable', false],
	['json of another shape', 200, '[1,2]', 'unreadable', false],
	['null', 200, 'null', 'unreadable', false],
	['no data', 200, { resource_response: { status: 'success' } }, 'unreadable', false],
	['200 with status failure', 200, { resource_response: { status: 'failure', message: 'x' } }, 'unreadable', false],
	['200 around a 404', 200, { resource_response: { status: 'failure', error: { http_status: 404, code: 30 } } }, 'not-found', false],
	['200 around a login wall', 200, { resource_response: { error: { code: 20, http_status: 412 } } }, 'refused', false],
	['bad request', 400, { resource_response: { error: { code: 1, http_status: 400 } } }, 'unreadable', false]
])('%s', async (_name, status, body, kind, waits) => {
	answer(body, status);
	const calls = [api.searchPins, api.searchBoards, api.getPin, api.getProfile, api.getProfileBoards];
	for (const call of calls) {
		const e = await failureOf(call('1'));
		expect(e.kind).toBe(kind);
		expect(e.retryAfterMs > 0).toBe(waits);
	}
});

test('the recorded error answers', async () => {
	answerFile('error_pin_not_found_404.json', 404);
	expect(await failureOf(api.getPin('1'))).toMatchObject({ kind: 'not-found', status: 404 });
	answerFile('error_login_required_412.json', 412);
	expect(await failureOf(api.getPin('1'))).toMatchObject({ kind: 'refused', status: 412 });
	// The resource itself is gone. That is not the same as a missing pin.
	answerFile('error_invalid_resource_404.json', 404);
	expect(await kindOf(api.getPin('1'))).toBe('unreadable');
});

test('aborting cancels at once and natively', async () => {
	const early = new AbortController();
	early.abort();
	expect(await kindOf(api.getPin('1', { signal: early.signal }))).toBe('cancelled');
	expect(fakes.router.requests).toHaveLength(0);

	fakes.router.delayMs = 5000;
	const late = new AbortController();
	const o = { signal: late.signal };
	const running = [api.getPin('1', o), api.searchPins('a', o), api.getBoardSections('5', o)].map(kindOf);
	const other = kindOf(api.getProfile('bob'));
	setTimeout(() => late.abort(), 5);
	expect(await Promise.all(running)).toEqual(['cancelled', 'cancelled', 'cancelled']);
	expect(await Promise.race([other, Promise.resolve('still running')])).toBe('still running');
	await Router.block({ reason: 'unset' });
	expect(await other).toBe('cancelled');
});
