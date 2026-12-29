// @vitest-environment jsdom
import { beforeEach, expect, test } from 'vitest';
import type { Board } from '../../src/lib/api/types.ts';
import { followBoard, follows } from '../../src/lib/data/follows.svelte.ts';
import { t } from '../../src/lib/i18n/index.svelte.ts';
import { fakes } from '../../src/lib/native/fake/index.ts';
import { BoardModel } from '../../src/routes/board/[username]/[slug]/board.svelte.ts';
import { clearScreens } from '../../src/lib/list/index.ts';
import { passBoard } from '../../src/lib/passed.ts';
import { boardPath } from '../../src/lib/paths.ts';
import { amount } from '../../src/routes/board/shared.ts';
import { visit } from '../../src/routes/board/visit.ts';
import { PersonModel } from '../../src/routes/person/[username]/person.svelte.ts';

const asked = (resource: string) => fakes.router.requests.filter((r) => r.url.includes(`/${resource}/`)).length;
const soon = (ms = 20) => new Promise((done) => setTimeout(done, ms));

beforeEach(async () => {
	fakes.reset();
	await follows.replaceAll([]);
});

test('amounts are short and names in addresses are escaped', () => {
	expect([1, 0, 4820, 774_820].map((n) => t('count.pins', { count: amount(n) }))).toEqual(['1 picture', '0 pictures', '4,820 pictures', '774.8K pictures']);
	expect(t('count.followers', { count: amount(1_034_271) })).toBe('1M followers');
	expect(boardPath({ username: 'a/b', slug: 'küche?' })).toBe('/board/a%2Fb/k%C3%BCche%3F');
});

test('a board without a known number asks for its details first, then for pins and sections', async () => {
	const m = new BoardModel('example_user', 'example-board');
	expect([m.id, m.name, m.list]).toEqual([null, null, null]);
	await m.start();
	expect(m.name).toBe('Example name');
	await m.list?.start();
	expect(m.list?.items.length).toBeGreaterThan(5);
	expect(asked('BoardSectionsResource')).toBe(0);
});

test('a followed board shows its pins although the details fail, and refresh gets both', async () => {
	await follows.toggle(followBoard({ id: '500', name: 'Kept name', username: 'someone', slug: 'kept' }));
	fakes.router.handler = ({ url }) => (url.pathname.includes('/BoardResource/') ? 'TIMEOUT' : null);
	const m = new BoardModel('Someone', 'kept');
	expect(m.name).toBe('Kept name');
	await Promise.all([m.start(), m.list?.start()]);
	expect(m.details.error?.kind).toBe('timeout');
	expect(m.list?.items.length).toBeGreaterThan(5);
	fakes.router.handler = null;
	await m.refresh();
	expect(m.details.error).toBeNull();
	expect(m.details.value?.id).toBe('23292191762110215');
});

test('refresh asks once more for sections that failed', async () => {
	const answer = (data: unknown) => ({ status: 200, body: JSON.stringify({ resource_response: { status: 'success', data } }) });
	let failing = true;
	fakes.router.handler = ({ url }) => {
		if (url.pathname.includes('/BoardResource/')) {
			const owner = { username: 'someone', full_name: 'Some One' };
			return answer({ id: '500', name: 'Example', url: '/someone/kept/', pin_count: 8, section_count: 1, owner });
		}
		if (!url.pathname.includes('/BoardSectionsResource/')) return null;
		return failing ? 'TIMEOUT' : answer([{ id: '777', title: 'Kitchen', pin_count: 3, slug: 'kitchen' }]);
	};
	const m = new BoardModel('someone', 'kept');
	await m.start();
	await expect.poll(() => m.sections.error?.kind).toBe('timeout');
	failing = false;
	const before = asked('BoardSectionsResource');
	await m.refresh();
	expect([m.sections.error, m.sections.value?.length, asked('BoardSectionsResource') - before]).toEqual([null, 1, 1]);
});

test('a board handed on by the profile is used only for its own address', () => {
	const board = { id: '7', name: 'Handed on', username: 'someone', slug: 'one', sectionCount: 0 } as Board;
	passBoard(board);
	expect(new BoardModel('someone', 'one').name).toBe('Handed on');
	expect(new BoardModel('someone', 'two').name).toBeNull();
});

test('leaving stops what is loading, and coming back asks again', async () => {
	fakes.router.delayMs = 30;
	const m = new PersonModel('example_user');
	void m.start();
	await soon(5);
	m.pause();
	await soon(60);
	expect([m.profile, m.boards.items.length, m.boards.phase, m.details.error]).toEqual([null, 0, 'idle', null]);
	await m.start();
	expect(m.profile?.name).toBe('Example User');
	const boards = m.boards;
	expect(boards.items.length).toBeGreaterThan(0);
	const before = fakes.router.requests.length;
	m.pause();
	await m.start();
	expect(m.boards).toBe(boards);
	expect(fakes.router.requests.length).toBe(before);
});

test('coming back after an instance was turned on or off tries again by itself', async () => {
	fakes.router.failWith = 'ROUTE_DOWN';
	const m = new PersonModel('example_user');
	await m.start();
	expect([m.details.error?.kind, m.boards.error?.kind, m.tab]).toEqual(['route-down', 'route-down', 'boards']);
	expect(asked('UserPinsResource')).toBe(0);
	m.pause();
	fakes.router.failWith = null;
	await m.start();
	expect([m.details.error, m.boards.error]).toEqual([null, null]);
});

test('without boards the pins open, unless the user chose the tab', async () => {
	const none = { status: 200, body: '{"resource_response":{"status":"success","data":[],"bookmark":"-end-"}}' };
	fakes.router.handler = ({ url }) => (url.pathname.includes('/BoardsFeedResource/') ? none : null);
	const m = new PersonModel('example_user');
	await m.start();
	expect(m.tab).toBe('pins');
	m.select('boards');
	await m.start();
	expect(m.tab).toBe('boards');
});

test('a change of route forgets what the screens had loaded over the old one', () => {
	const make = () => ({ pause() {} });
	const first = visit('test', make).model;
	expect(visit('test', make).model).toBe(first);
	clearScreens();
	expect(visit('test', make).model).not.toBe(first);
});
