import { beforeEach, expect, test, vi } from 'vitest';
import { library } from '../../src/lib/data/library.svelte.ts';
import { loadData } from '../../src/lib/data/load.ts';
import { collectionTable, pinTable } from '../../src/lib/data/tables.svelte.ts';
import { fakes } from '../../src/lib/native/fake/index.ts';
import { downloadPin, unsave } from '../../src/lib/ui/pin-actions.ts';
import type { ToastAction } from '../../src/lib/ui/toast.svelte.ts';
import {
	deleteCollection, downloadAll, putInto, putIntoNew, removeFromCollection, saveAsFile, shareAsFile, shareAsLink
} from '../../src/routes/library/parts/jobs.ts';
import { readFile } from '../../src/routes/import/parts/read.ts';
import { collectionKey, idOf, range, samplePin, seedOf } from './seed.ts';

interface Said { id: number; text: string; sub?: string; action?: ToastAction; pins?: { id: string }[]; still?: () => unknown }
const said: Said[] = [];
vi.mock('../../src/lib/ui/toast.svelte.ts', () => ({
	messages: { holds: (id: number) => said.at(-1)?.id === id },
	toast: (text: string, action?: ToastAction, more = {}) => said.push({ id: said.length + 1, text, action, ...more }),
	working: (text: string) => (said.push({ id: said.length + 1, text }), () => {})
}));
vi.mock('../../src/lib/ui/index.ts', async () => ({
	...(await import('../../src/lib/ui/pin-actions.ts')),
	...(await import('../../src/lib/ui/undo.ts')),
	...(await import('../../src/lib/ui/toast.svelte.ts'))
}));

const last = () => said.at(-1)!;
const press = () => last().action!.run();
const samples = (...ns: number[]) => ns.map((n) => samplePin(n));
const state = () => ({ pins: library.pins.map((s) => s.pin.id), collections: library.collections.map((c) => [c.name, c.pinIds]) });
const collection = (i: number) => library.collections.find((c) => c.id === collectionKey(i))!;

beforeEach(async () => {
	said.length = 0;
	(globalThis as { __pinfoldSeed?: unknown }).__pinfoldSeed = seedOf({
		pins: 12,
		collections: [['Kitchen', [3, 1, 2, 5]], ['Balcony', [2, 7]]]
	});
	fakes.reset();
	await loadData();
	await Promise.all([pinTable.reload(), collectionTable.reload()]);
	expect(library.pins).toHaveLength(12);
});

test('removing several from everywhere can be undone, with every place as it was, also on disk', async () => {
	const before = state();
	expect(await unsave(samples(1, 2, 3))).toBe(true);
	expect(last().text).toBe('Unsaved 3 pictures, also from their collections');
	expect(collection(0).pinIds).toEqual([idOf(5)]);
	await press();
	expect(state()).toEqual(before);
	expect(last().text).toBe('Put back');
	await Promise.all([pinTable.reload(), collectionTable.reload()]);
	expect(state()).toEqual(before);
});

test('an undo that cannot be stored says so and can be tried again', async () => {
	const before = state();
	await unsave(samples(1, 2, 3));
	fakes.store.failWrites = 'STORAGE_FULL';
	await press();
	expect(last().text).toBe("Not put back. The phone's storage is full.");
	fakes.store.failWrites = null;
	await press();
	expect(state()).toEqual(before);
});

test('unsaving is all or nothing', async () => {
	const before = state();
	fakes.store.failWrites = 'STORAGE_ERROR';
	expect(await unsave(samples(0, 1, 2))).toBe(false);
	expect(last()).toMatchObject({ text: 'Not changed. Try again.', action: undefined });
	expect(state()).toEqual(before);
});

test('several in a row are one message, and Undo brings all of them back', async () => {
	const before = state();
	await unsave(samples(0));
	expect(last().text).toBe('Unsaved');
	await unsave(samples(3));
	expect(last().text).toBe('Unsaved 2 pictures, also from Kitchen');
	expect(last().pins?.map((p) => p.id)).toEqual([0, 3].map(idOf));
	await unsave(samples(2));
	expect(last().text).toBe('Unsaved 3 pictures, also from their collections');
	await press();
	expect(state()).toEqual(before);

	await unsave(samples(4));
	expect(last().text).toBe('Unsaved');
	await removeFromCollection(collection(0), samples(1));
	expect(last().text).toBe('Removed from Kitchen. Still in All saved.');
});

test('a picture saved again and unsaved again counts once, and Undo brings all back where they were at first', async () => {
	const before = state();
	await unsave(samples(3, 4));
	await library.save(samplePin(3));
	// What the message on the screen does by itself.
	expect(last().still!()).toMatchObject({ text: 'Unsaved' });
	await unsave(samples(3));
	expect(last().text).toBe('Unsaved 2 pictures');
	expect(last().pins).toHaveLength(2);
	await press();
	expect(new Set(state().pins)).toEqual(new Set(before.pins));
	expect(state().collections).toEqual(before.collections);
});

test('downloads that failed can be tried again, those that are there are left alone', async () => {
	fakes.device.failWith = 'BAD_CONTENT';
	const again = vi.fn();
	const left = await downloadAll(samples(0, 1), (n) => (n === 1 && (fakes.device.failWith = null), true), again);
	expect(left.map((p) => p.id)).toEqual([idOf(0)]);
	await press();
	expect(again).toHaveBeenCalledWith(left);
});

test('downloads end when an instance is turned on or off, and nothing is tried again by itself', async () => {
	fakes.device.failWith = 'CANCELLED';
	const left = await downloadAll(samples(0, 1, 2), () => true, vi.fn());
	expect(left).toHaveLength(3);
	expect(fakes.device.calls.filter((c) => c.method === 'saveMedia')).toHaveLength(1);
	expect(last()).toMatchObject({ text: 'Nothing was downloaded. Stopped.', action: undefined });
});

test('leaving a collection keeps the pin in the library, and undo restores the order', async () => {
	const before = state();
	expect(await removeFromCollection(collection(0), samples(1, 5))).toBe(true);
	expect(last().text).toBe('Removed 2 pictures from Kitchen. Still in All saved.');
	expect(library.isSaved(idOf(1))).toBe(true);
	await press();
	expect(state()).toEqual(before);
	fakes.store.failWrites = 'STORAGE_FULL';
	expect(await removeFromCollection(collection(0), samples(1))).toBe(false);
	expect(last().text).toBe("Not removed. The phone's storage is full.");
	expect(state()).toEqual(before);
});

test('a deleted collection comes back whole; a failed deletion deletes nothing', async () => {
	const before = state();
	expect(await deleteCollection(collection(0))).toBe(true);
	expect(library.collections).toHaveLength(1);
	expect(library.pins).toHaveLength(12);
	expect(last().text).toBe('Kitchen is deleted. Its pictures are still in All saved.');
	await press();
	expect(state()).toEqual(before);
	fakes.store.failWrites = 'STORAGE_ERROR';
	expect(await deleteCollection(collection(0))).toBe(false);
	expect(state()).toEqual(before);
});

test('a collection can go with its pictures, except those that are elsewhere too, and all come back', async () => {
	const before = state();
	expect(await deleteCollection(collection(0), true)).toBe(true);
	expect(last().text).toBe('Kitchen is deleted. 3 pictures are no longer saved.');
	expect([3, 1, 2, 5].map((n) => library.isSaved(idOf(n)))).toEqual([false, false, true, false]);
	await press();
	expect(state()).toEqual(before);
	await Promise.all([pinTable.reload(), collectionTable.reload()]);
	expect(state()).toEqual(before);
});

test('adding keeps the order, skips what is there, is all or nothing, and can be undone', async () => {
	const before = state();
	await putInto(collection(1), samples(7, 8, 9));
	expect(collection(1).pinIds).toEqual([8, 9, 2, 7].map(idOf));
	expect(last().text).toBe('Added 2 pictures to Balcony');
	await press();
	expect(state()).toEqual(before);
	await putInto(collection(1), samples(7));
	expect(last().text).toBe('Already in Balcony');
	fakes.store.failWrites = 'STORAGE_FULL';
	expect(await putInto(collection(1), samples(0, 1, 2, 3))).toBe(false);
	expect(last().text).toBe("Not saved. The phone's storage is full.");
	expect(state()).toEqual(before);
});

test('what was put back or taken out since then is no longer counted by the message', async () => {
	await removeFromCollection(collection(0), samples(1, 2));
	await putInto(collection(0), samples(1));
	expect(said[0].still!()).toMatchObject({ text: 'Removed from Kitchen. Still in All saved.' });
	const added = said[1];
	await removeFromCollection(collection(0), samples(1));
	expect(added.still!()).toBe(false);
	const again = last();
	await library.deleteCollection(collectionKey(0));
	expect(again.still!()).toBe(false);
});

test('moving takes pictures out of one collection and into another, and undo puts them back in their places', async () => {
	const before = state();
	expect(await putInto(collection(1), samples(1, 2), collection(0))).toBe(true);
	expect(last().text).toBe('Moved 2 pictures to Balcony');
	expect(state().collections).toEqual([['Kitchen', [3, 5].map(idOf)], ['Balcony', [1, 2, 7].map(idOf)]]);
	await library.save(samplePin(9), collectionKey(1));
	await press();
	expect(state().collections).toEqual([before.collections[0], ['Balcony', [9, 2, 7].map(idOf)]]);
});

test('moving to a new collection makes it, and undo takes it away again unless something else is in it', async () => {
	const before = state();
	await putIntoNew('Garden', samples(3, 1), collection(0));
	expect(last().text).toBe('Moved 2 pictures to Garden');
	expect(state().collections[0]).toEqual(['Garden', [3, 1].map(idOf)]);
	await press();
	expect(state()).toEqual(before);
	await putIntoNew('Garden', samples(3), collection(0));
	await library.save(samplePin(9), library.collections.find((c) => c.name === 'Garden')!.id);
	await press();
	expect(state().collections[0]).toEqual(['Garden', [idOf(9)]]);
	expect(collection(0).pinIds).toEqual([3, 1, 2, 5].map(idOf));
});

test('downloads count what was really saved', async () => {
	const pins = range(0, 4).map((n) => samplePin(n));
	expect(await downloadAll(pins)).toEqual([]);
	expect(last()).toMatchObject({ text: 'Downloaded all 4.', sub: 'In the folder Pictures/Pinfold', action: { label: 'Open last one', offer: true } });

	const device = fakes.device;
	const left = await downloadAll(pins, (n) => {
		device.failWith = n === 1 || n === 2 ? 'BAD_CONTENT' : null;
		return true;
	});
	expect(left.map((p) => p.id)).toEqual([1, 2].map(idOf));
	expect(last().text).toBe("Downloaded 2 of 4. The others didn't load. They are still selected.");
	expect(last()).toMatchObject({ sub: 'In the folder Pictures/Pinfold', action: { label: 'Open last one' } });
	device.failWith = null;
	await downloadAll(pins, (n) => {
		device.failWith = n === 3 ? 'BAD_CONTENT' : null;
		return true;
	}, () => {});
	expect(last()).toMatchObject({ text: "Downloaded 3 of 4. The other one didn't load. It is still selected.", action: { label: 'Try again' } });
	// It shows the one that failed, and that one is in no folder.
	expect(last().sub).toBeUndefined();

	device.failWith = 'BAD_CONTENT';
	expect(await downloadAll(pins)).toHaveLength(4);
	expect(last().text).toBe('Nothing was downloaded.');
	expect(last().sub ?? last().action).toBeUndefined();

	device.calls.length = 0;
	device.failWith = 'STORAGE_FULL';
	expect(await downloadAll(pins)).toHaveLength(4);
	expect(device.calls).toHaveLength(1);
	expect(last().text).toBe("Nothing was downloaded. The phone's storage is full.");

	device.failWith = 'ROUTE_DOWN';
	await downloadAll(pins);
	expect(last().text).toBe("Nothing was downloaded. Pinterest can't be reached right now.");

	device.failWith = null;
	expect(await downloadAll(pins, (n) => n < 3)).toHaveLength(1);
	expect(last().text).toBe('Downloaded 3 of 4. Stopped.');
});

test('a video that has no file is saved as a picture, and the message says so', async () => {
	const video = (type: 'mp4' | 'hls') => ({ url: `https://v1.pinimg.com/a.${type}`, type, durationMs: 1000, w: 1, h: 1 });
	const stream = { ...video('hls'), url: 'https://v1.pinimg.com/videos/iht/hls/a/b.m3u8' };
	await downloadAll([samplePin(1, { video: stream })]);
	expect(last()).toMatchObject({ text: 'Downloaded', sub: 'In the folder Movies/Pinfold', action: { label: 'Open' } });
	fakes.device.noVideoFile = true;
	await downloadAll([samplePin(1, { video: stream })]);
	expect(fakes.device.calls.map((c) => (c.args as { type: string }).type)).toEqual(['video', 'video', 'image']);
	expect(last()).toMatchObject({ text: 'Only the picture was downloaded, not the video', sub: 'In the folder Pictures/Pinfold' });

	fakes.device.noVideoFile = false;
	fakes.device.calls.length = 0;
	await downloadAll([samplePin(1, { video: video('mp4') }), samplePin(2, { video: video('hls') })]);
	expect(fakes.device.calls.map((c) => (c.args as { type: string }).type)).toEqual(['video', 'image']);
	expect(last()).toMatchObject({
		text: 'Downloaded all 2. One video was downloaded as a picture.',
		sub: 'In the folders Movies/Pinfold and Pictures/Pinfold'
	});
});

test('a video that broke off is not swapped for a picture, and can be tried again', async () => {
	const url = 'https://v1.pinimg.com/a.mp4';
	const pin = samplePin(1, { video: { url, type: 'mp4', durationMs: 1000, w: 1, h: 1 } });
	fakes.device.failWith = 'SERVER_ERROR';
	expect(await downloadPin(pin)).toBe(false);
	expect(fakes.device.calls.map((c) => (c.args as { type: string }).type)).toEqual(['video']);
	expect(last()).toMatchObject({ text: "Not downloaded. Pinterest isn't answering right now.", action: { label: 'Try again' } });
});

test('a shared file can be read back with every pin in order', async () => {
	await shareAsFile(collection(0));
	const { name, text } = fakes.device.calls.at(-1)!.args as { name: string; text: string };
	expect(name).toBe('Kitchen.pinfold.json');
	const found = readFile(text);
	expect(found.kind === 'file' && found.preview.data.collections[0].pinIds).toEqual([3, 1, 2, 5].map(idOf));
	expect(said).toEqual([]);

	fakes.device.exportSaved = false;
	await saveAsFile(collection(0));
	expect(said).toEqual([]);
	fakes.device.exportSaved = true;
	await saveAsFile(collection(0));
	expect(last().text).toBe('File saved');
});

test('more than 3000 pins do not fit in a shared file, and nothing is sent', async () => {
	await library.createCollection('Huge', range(0, 3001).map((n) => samplePin(n)));
	const huge = library.collections.find((c) => c.name === 'Huge')!;
	await shareAsFile(huge);
	expect(last().text).toBe('A file can hold 3,000 pictures. This collection has 3,001.');
	expect(fakes.device.calls).toEqual([]);
});

test('while a link is being made, another one is refused in words, also for another collection', async () => {
	fakes.router.delayMs = 50;
	const shared = () => fakes.device.calls.filter((c) => c.method === 'shareText').length;
	const first = shareAsLink(collection(0));
	await shareAsLink(collection(1));
	expect(last().text).toBe('The link for Kitchen is still being made. Try again after that.');
	await shareAsLink(collection(0));
	expect(last().text).toBe('Making the link…');
	await first;
	expect(shared()).toBe(1);
	await shareAsLink(collection(1));
	expect(shared()).toBe(2);
	expect(fakes.router.requests).toHaveLength(2);
});
