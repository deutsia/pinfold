import { beforeEach, expect, test } from 'vitest';
import { fakes } from '../../src/lib/native/fake/index.ts';
import { BoardFetch } from '../../src/routes/board/board-fetch.svelte.ts';
import { rawPin } from '../feed/screens.ts';

const PAGES = [[1, 2, 3], [3, 4], [5]];
let refuse = -1;

beforeEach(() => {
	fakes.reset();
	refuse = -1;
	fakes.router.handler = ({ url }) => {
		const [mark] = JSON.parse(url.searchParams.get('data')!).options.bookmarks ?? [];
		const n = Number(mark || 0);
		if (n === refuse) return 'ROUTE_DOWN';
		const bookmark = n + 1 < PAGES.length ? String(n + 1) : '-end-';
		return { status: 200, body: JSON.stringify({ resource_response: { status: 'success', data: PAGES[n].map((i) => rawPin(i)), bookmark } }) };
	};
});
const ids = (f: BoardFetch) => f.found.map((p) => Number(p.id) - 700_000);

test('reads all pages of a board, each picture once', async () => {
	const f = new BoardFetch('901', 0);
	await f.start();
	expect([ids(f), f.finished, f.running, f.error]).toEqual([[1, 2, 3, 4, 5], true, false, null]);
});

test('goes on after a failure where it stopped', async () => {
	const f = new BoardFetch('901', 0);
	refuse = 1;
	await f.start();
	expect([ids(f), f.finished, f.error?.kind]).toEqual([[1, 2, 3], false, 'route-down']);
	refuse = -1;
	await f.start();
	expect([ids(f), f.finished, f.error]).toEqual([[1, 2, 3, 4, 5], true, null]);
});

test('stops when told to and keeps what is there', async () => {
	const f = new BoardFetch('901', 20);
	const running = f.start();
	await new Promise((done) => setTimeout(done, 8));
	f.stop();
	await running;
	expect([ids(f), f.finished, f.running, f.error]).toEqual([[1, 2, 3], false, false, null]);
});
