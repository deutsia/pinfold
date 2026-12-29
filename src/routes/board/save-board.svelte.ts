// Saves whole boards as collections, page after page, also after the user has gone on to other screens. How far it came
// is kept with the collection, so nothing is lost when Pinfold is closed.
import { sentences, t } from '$lib/i18n/index.svelte.ts';
import { SvelteMap } from 'svelte/reactivity';
import { goto } from '$app/navigation';
import { getBoardPins, newTry, toApiError } from '$lib/api/index.ts';
import type { ApiError } from '$lib/api/types.ts';
import { library } from '$lib/data/library.svelte.ts';
import type { Collection, SavedBoard } from '$lib/data/model.ts';
import { allowPin } from '$lib/list/index.ts';
import { describe, notSaved, toast } from '$lib/ui/index.ts';
import { collectionHref, freeName } from '../library/parts/local.ts';

/** Between two requests, however many boards are being saved. */
const GAP_MS = 500;
let nextTurn = 0;
function turn(): Promise<void> {
	// Not the time of day, which may be set back.
	const now = performance.now();
	const at = Math.max(now, nextTurn);
	nextTurn = at + GAP_MS;
	return new Promise((done) => setTimeout(done, at - now));
}

/** By the id of the collection. */
const running = new SvelteMap<string, AbortController>();

const find = (id: string) => library.collections.find((c) => c.id === id);
const unfinished = (id: string) => {
	const board = find(id)?.board;
	return board && !board.done ? board : null;
};

export interface Progress { number: number; total: number; running: boolean }

/** How far the saving has come. Null when all is there, and for every other collection. */
export function progressOf({ id, board }: Collection): Progress | null {
	return board && !board.done ? { number: board.read, total: Math.max(board.total, board.read), running: running.has(id) } : null;
}
export const progressText = ({ number, total, running }: Progress) => t(running ? 'board.savingOf' : 'board.stoppedAt', { number, total });

/** The collection that was made from this board. */
export const collectionOf = (boardId: string) => library.collections.find((c) => c.board?.id === boardId) ?? null;

export async function saveBoard(id: string, name: string, total: number): Promise<void> {
	const free = freeName(name);
	const { result, id: made } = await library.createForBoard(free, { id, total });
	if (!result.ok) return void toast(notSaved(result));
	const stop = { label: t('all.stop'), run: () => stopSaving(made), offer: true };
	void goOn(made);
	toast(t('board.fillsUp', { name: free }), stop, { still: () => running.has(made) });
}

export function stopSaving(id: string): void {
	if (!halt(id)) return;
	const c = find(id);
	if (!c) return;
	const count = c.pinIds.length;
	const text = count > 0 ? t('board.stoppedWith', { count, name: c.name }) : t('job.stopped');
	toast(text, { label: t('import.goOn'), run: () => goOn(id), offer: true }, { still: () => !running.has(id) && !!unfinished(id) });
}
function halt(id: string): boolean {
	running.get(id)?.abort();
	return running.delete(id);
}

/** Goes on from the page where it stopped. */
export async function goOn(id: string, again = false): Promise<void> {
	if (running.has(id)) return;
	const mine = new AbortController();
	const { signal } = mine;
	running.set(id, mine);
	try {
		for (let first = true, board = unfinished(id); board; first = false, board = unfinished(id)) {
			await turn();
			if (signal.aborted) return;
			const [from, pins] = await nextPage(board, signal, first, again);
			if (signal.aborted) return;
			const r = await library.fillFromBoard(id, pins.filter(allowPin), from);
			if (!r.ok) return failed(id, notSaved(r));
			if (from.done && !signal.aborted) return finished(id);
		}
	} catch (e) {
		if (!signal.aborted) failed(id, toApiError(e));
	} finally {
		if (running.get(id) === mine) running.delete(id);
	}
}

/** The next pictures, and how far the board is read with them. */
async function nextPage(board: SavedBoard, signal: AbortSignal, first: boolean, again: boolean) {
	const read = async (from: SavedBoard) => {
		const { items, next } = await getBoardPins(from.id, { cursor: from.cursor, signal });
		const out = items.filter((p) => !allowPin(p)).length;
		const done = next === null || next === from.cursor;
		return [{ ...from, read: from.read + items.length, out: from.out + out, cursor: next, done }, items] as const;
	};
	try {
		return await newTry(first && again, read(board));
	} catch (e) {
		// After a long time Pinterest may not know the place any more.
		if (!first || board.cursor === null || !['unreadable', 'not-found'].includes(toApiError(e).kind)) throw e;
		// What was read before is passed over, so that nothing the user took out comes back.
		let [from, pins] = await read({ ...board, cursor: null, read: 0, out: 0 });
		while (from.read <= board.read && !from.done) {
			await turn();
			[from, pins] = await read(from);
		}
		return [from, pins.slice(Math.max(0, pins.length - (from.read - board.read)))] as const;
	}
}

function finished(id: string) {
	const c = find(id);
	if (!c?.board) return;
	const { out } = c.board;
	const href = collectionHref(id);
	const open = location.pathname === href ? undefined : { label: t('all.open'), run: () => goto(href), offer: true };
	toast(t('board.savedAll', { count: c.pinIds.length, name: c.name }), open, { sub: out > 0 ? t('board.leftOut', { count: out }) : undefined });
}

function failed(id: string, why: ApiError | string) {
	halt(id);
	const c = find(id);
	if (!c) return;
	const { title, remedies } = typeof why === 'string' ? { title: why, remedies: ['retry'] } : describe(why.kind);
	const retry = remedies.includes('retry') ? { label: t('all.tryAgain'), run: () => goOn(id, true), retry: true } : undefined;
	toast(sentences(t('board.notComplete', { name: c.name }), title), retry, { still: () => !running.has(id) && !!unfinished(id) });
}
