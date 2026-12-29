import { beforeEach, expect, test, vi } from 'vitest';
import { fakes } from '../../src/lib/native/fake/index.ts';
import { library } from '../../src/lib/data/library.svelte.ts';
import { loadData } from '../../src/lib/data/load.ts';
import { collectionTable, pinTable } from '../../src/lib/data/tables.svelte.ts';
import { rawPin } from '../feed/screens.ts';

const said: string[] = [];
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('../../src/lib/ui/index.ts', async () => ({
	...(await import('../../src/lib/ui/pin-actions.ts')),
	...(await import('../../src/lib/ui/failure.ts')),
	toast: (text: string) => said.push(text)
}));
const { collectionOf, goOn, progressOf, saveBoard, stopSaving } = await import('../../src/routes/board/save-board.svelte.ts');

const PAGES = [[1, 2, 3], [3, 4], [5]];
/** What the request for a page gets instead of its pictures. */
let answer: (page: number) => 'ROUTE_DOWN' | { status: number; body: string } | null;
const asked: number[] = [];

beforeEach(async () => {
	vi.stubGlobal('location', { pathname: '/' });
	fakes.reset();
	await loadData();
	await Promise.all([pinTable.reload(), collectionTable.reload()]);
	said.length = asked.length = 0;
	answer = () => null;
	fakes.router.handler = ({ url }) => {
		const [mark] = JSON.parse(url.searchParams.get('data')!).options.bookmarks ?? [];
		const n = Number(mark || 0);
		asked.push(n);
		const bookmark = n + 1 < PAGES.length ? String(n + 1) : '-end-';
		const data = PAGES[n].map((i) => rawPin(i));
		return answer(n) ?? { status: 200, body: JSON.stringify({ resource_response: { status: 'success', data, bookmark } }) };
	};
});
const made = () => collectionOf('901')!;
const numbers = () => made().pinIds.map((id) => Number(id) - 700_000);
const resting = () => vi.waitFor(() => expect(progressOf(made())?.running ?? false).toBe(false), 5000);

test('reads all pages of a board, each picture once', async () => {
	await saveBoard('901', 'Kitchen', 6);
	expect(progressOf(made())).toEqual({ number: 0, total: 6, running: true });
	await resting();
	expect([numbers(), progressOf(made()), asked]).toEqual([[1, 2, 3, 4, 5], null, [0, 1, 2]]);
	expect(library.pins.map((s) => Number(s.pin.id) - 700_000)).toEqual([1, 2, 3, 4, 5]);
	expect(said.at(-1)).toBe('Saved 5 pictures in Kitchen');
});

test('goes on after a failure where it stopped, without bringing back what was removed', async () => {
	answer = (n) => (n === 1 ? 'ROUTE_DOWN' : null);
	await saveBoard('901', 'Kitchen', 6);
	await resting();
	expect([numbers(), progressOf(made())]).toEqual([[1, 2, 3], { number: 3, total: 6, running: false }]);
	expect(said.at(-1)).toBe("Kitchen isn't complete yet. Pinterest can't be reached right now.");
	answer = () => null;
	await library.remove([made().pinIds[0]]);
	// As after a new start of the app.
	await Promise.all([pinTable.reload(), collectionTable.reload()]);
	await goOn(made().id);
	expect([numbers(), progressOf(made()), asked]).toEqual([[2, 3, 4, 5], null, [0, 1, 1, 2]]);
});

test('stops when told to, and keeps what is there', async () => {
	await saveBoard('901', 'Kitchen', 6);
	await vi.waitFor(() => expect(numbers()).toHaveLength(3), 5000);
	stopSaving(made().id);
	expect(said.at(-1)).toBe('Stopped. 3 pictures are in Kitchen.');
	await new Promise((done) => setTimeout(done, 700));
	expect([numbers(), asked]).toEqual([[1, 2, 3], [0]]);
	expect(progressOf(made())).toEqual({ number: 3, total: 6, running: false });
});

test('goes on when the clock of the phone is set back', async () => {
	await saveBoard('901', 'Kitchen', 6);
	await vi.waitFor(() => expect(numbers()).toHaveLength(3), 5000);
	const now = Date.now;
	const clock = vi.spyOn(Date, 'now').mockImplementation(() => now.call(Date) - 3_600_000);
	try {
		await vi.waitFor(() => expect(numbers()).toEqual([1, 2, 3, 4, 5]), 4000);
	} finally {
		clock.mockRestore();
	}
});

test('a full phone and a deleted collection end it', async () => {
	await saveBoard('901', 'Kitchen', 6);
	fakes.store.failWrites = 'STORAGE_FULL';
	await resting();
	expect(said.at(-1)).toBe("Kitchen isn't complete yet. Not saved. The phone's storage is full.");
	expect(numbers()).toEqual([]);
	fakes.store.failWrites = null;
	const going = goOn(made().id);
	await vi.waitFor(() => expect(numbers()).toHaveLength(3), 5000);
	await library.deleteCollection(made().id, true);
	await going;
	expect([library.collections, library.pins]).toEqual([[], []]);
});

test('starts over when Pinterest does not know the place any more', async () => {
	answer = (n) => (n === 1 ? 'ROUTE_DOWN' : null);
	await saveBoard('901', 'Kitchen', 6);
	await resting();
	answer = (n) => (n === 1 && asked.length === 3 ? { status: 200, body: '{}' } : null);
	await goOn(made().id);
	expect([numbers(), asked]).toEqual([[1, 2, 3, 4, 5], [0, 1, 1, 0, 1, 2]]);
});

test('starting over does not bring back what was removed', async () => {
	answer = (n) => (n === 1 ? 'ROUTE_DOWN' : null);
	await saveBoard('901', 'Kitchen', 6);
	await resting();
	await library.remove([made().pinIds[0]]);
	answer = (n) => (n === 1 && asked.length === 3 ? { status: 200, body: '{}' } : null);
	await goOn(made().id);
	expect([numbers(), progressOf(made())]).toEqual([[2, 3, 4, 5], null]);
	expect(library.pins.map((s) => Number(s.pin.id) - 700_000)).toEqual([2, 3, 4, 5]);
});
