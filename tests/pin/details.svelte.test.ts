import { afterEach, beforeEach, expect, test } from 'vitest';
import { library } from '../../src/lib/data/library.svelte.ts';
import { fakes } from '../../src/lib/native/fake/index.ts';
import { Router } from '../../src/lib/native/index.ts';
import { forgetAnswers, knownPin, loadRelated, pinDetails } from '../../src/lib/pin/details.svelte.ts';
import { samplePin } from './sample.ts';

const ID = '23292123068924021';
const OPAQUE = 'e1_abcdefghijklmnop';
beforeEach(() => {
	fakes.reset();
	forgetAnswers();
});
afterEach(async () => {
	for (const s of [...library.pins]) await library.remove([s.pin.id]);
});
const signal = new AbortController().signal;
const resources = () => fakes.router.requests.map((r) => /\/resource\/(\w+)|search\.php/.exec(r.url)?.[1] ?? 'instance');

test('the tile shows at once, the answer completes it, and it is asked for only once', async () => {
	const first = samplePin({ id: ID, title: '' });
	const d = pinDetails(ID, first);
	expect(d.pin).toBe(first);
	const done = d.start();
	expect(d.loading).toBe(true);
	expect(d.pin).toBe(first);
	await done;
	expect(d.pin?.title).toBe('Example title');
	expect(d.pin?.image.sizes[0]).toEqual(first.image.sizes[0]);
	const again = pinDetails(ID, first);
	expect(again.pin?.title).toBe('Example title');
	await again.start();
	expect(resources()).toEqual(['PinResource']);
});

test.each([
	['OFFLINE', 'offline'], ['ROUTE_DOWN', 'route-down'], ['TIMEOUT', 'timeout'], ['BLOCKED', 'route-blocked']
] as const)('%s: the pin stays, the reason is told, and trying again works', async (code, kind) => {
	const first = samplePin({ id: ID });
	fakes.router.failWith = code;
	const d = pinDetails(ID, first);
	await d.start();
	expect(d.pin).toBe(first);
	expect(d.error?.kind).toBe(kind);
	fakes.router.failWith = null;
	await d.start();
	expect(d.error).toBeNull();
	expect(d.pin?.description).toBe('Example description');
});

test('a pin that is gone keeps its picture', async () => {
	const first = samplePin({ id: '404' });
	const d = pinDetails('404', first);
	await d.start();
	expect([d.pin, d.gone, d.error]).toEqual([first, true, null]);
});

test('an opaque id is never asked for', async () => {
	const d = pinDetails(OPAQUE, samplePin({ id: OPAQUE }));
	await d.start();
	expect(fakes.router.requests).toEqual([]);
	expect(d.error).toBeNull();
});

test('leaving stops the request and reports nothing', async () => {
	fakes.router.delayMs = 30;
	const d = pinDetails(ID, null);
	const done = d.start();
	d.dispose();
	await done;
	expect([d.pin, d.error]).toEqual([null, null]);
});

test('stopping the wait is told and can be taken back', async () => {
	fakes.router.delayMs = 30;
	const d = pinDetails(ID, null);
	const done = d.start();
	d.cancel();
	await done;
	expect(d.error?.kind).toBe('cancelled');
	await d.start();
	expect(d.pin?.id).toBe(ID);
});

test('the tile comes first, then the library; the id must fit', async () => {
	const stored = samplePin({ id: ID, title: 'Stored' });
	await library.save(stored);
	expect(knownPin(ID, samplePin({ id: ID, title: 'Tile' }))?.title).toBe('Tile');
	expect(knownPin(ID, samplePin({ id: '5' }))?.title).toBe('Stored');
	expect(knownPin('6')).toBeNull();
});

test('more like this: the related feed, and a search for the words where that cannot answer', async () => {
	const first = await loadRelated(samplePin({ id: ID }), null, signal);
	expect(first.items.length).toBeGreaterThan(5);
	expect(resources()).toEqual(['RelatedPinFeedResource']);

	fakes.router.handler = ({ url }) => (url.pathname.includes('RelatedPinFeed') ? { status: 404, body: '{}' } : null);
	const found = await loadRelated(samplePin({ id: ID }), null, signal);
	expect(found.items.length).toBeGreaterThan(5);
	expect(found.next).toMatch(/^w:/);
	const next = await loadRelated(samplePin({ id: ID }), found.next, signal);
	expect(next.items[0].id).not.toBe(found.items[0].id);
	expect(resources().slice(1)).toEqual(['RelatedPinFeedResource', 'BaseSearchResource', 'BaseSearchResource']);
});

test('more like this works through an instance for a pin with a number', async () => {
	await Router.setRoute({
		config: { mode: 'instance', base: 'https://binternet.example.org', images: 'query' }
	});
	const { items } = await loadRelated(samplePin({ id: ID }), null, signal);
	expect(items.length).toBeGreaterThan(0);
	expect(fakes.router.requests.map((r) => r.kind)).toEqual(['instance-search']);
});

test('other failures are passed on, and the pin itself is left out', async () => {
	fakes.router.failWith = 'TIMEOUT';
	await expect(loadRelated(samplePin({ id: ID }), null, signal)).rejects.toMatchObject({ kind: 'timeout' });
	fakes.router.failWith = null;
	const { items } = await loadRelated(samplePin({ id: ID }), null, signal);
	const again = await loadRelated({ ...samplePin({ id: ID }), image: items[0].image }, null, signal);
	expect(again.items.map((p) => p.id)).not.toContain(items[0].id);
});
