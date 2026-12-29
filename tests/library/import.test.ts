// @vitest-environment jsdom
import { beforeEach, expect, test } from 'vitest';
import { loadData } from '../../src/lib/data/load.ts';
import { pinTable } from '../../src/lib/data/tables.svelte.ts';
import { fakes } from '../../src/lib/native/fake/index.ts';
import { PinFetch } from '../../src/routes/import/parts/pin-fetch.svelte.ts';
import { getOldShare, getShared, ImportProblem, pickFile, readFile } from '../../src/routes/import/parts/read.ts';
import { idOf, seedOf } from './seed.ts';

const LIVE = ['23292123068924021', '23292123064886823', '23292123064886824'];
const URL_ = 'https://paste.rs/abcde';
const never = new AbortController().signal;

beforeEach(async () => {
	(globalThis as { __pinfoldSeed?: unknown }).__pinfoldSeed = seedOf({ pins: 3 });
	fakes.reset();
	await loadData();
	await pinTable.reload();
});

const idIn = (url: string) => (JSON.parse(new URL(url).searchParams.get('data')!) as { options: { id: string } }).options.id;
const askedFor = () => fakes.router.requests.map((r) => idIn(r.url));

test('pins come in order; saved ones are not asked for; missing ones are counted', async () => {
	const fetch = new PinFetch([LIVE[0], idOf(1), '404', LIVE[1]], 0);
	await fetch.start();
	expect(fetch.finished).toBe(true);
	expect(fetch.found.map((p) => p.id)).toEqual([LIVE[0], idOf(1), LIVE[1]]);
	expect(fetch.gone).toBe(1);
	expect(askedFor()).toEqual([LIVE[0], '404', LIVE[1]]);
});

test('a dead route stops at once and keeps what was found; trying again goes on there', async () => {
	const fetch = new PinFetch(LIVE, 0);
	fakes.router.handler = ({ url }) => (idIn(url.href) === LIVE[1] ? 'ROUTE_DOWN' : null);
	await fetch.start();
	expect([fetch.error?.kind, fetch.done, fetch.found.length, fetch.running]).toEqual(['route-down', 1, 1, false]);
	expect(fakes.router.requests).toHaveLength(2);
	fakes.router.handler = null;
	await fetch.start();
	expect(fetch.found.map((p) => p.id)).toEqual(LIVE);
	expect([fetch.error, fetch.gone, fetch.finished]).toEqual([null, 0, true]);
});

test('one unreadable pin is skipped, three in a row stop it and are asked for again', async () => {
	const bad = new Set([LIVE[0]]);
	fakes.router.handler = ({ url }) => (bad.has(idIn(url.href)) ? { status: 200, body: '{"x":1}' } : null);
	const one = new PinFetch(LIVE, 0);
	await one.start();
	expect([one.unreadable, one.found.length, one.finished]).toEqual([1, 2, true]);

	for (const id of LIVE) bad.add(id);
	const all = new PinFetch([...LIVE, '5'], 0);
	await all.start();
	expect([all.error?.kind, all.done, all.unreadable]).toEqual(['unreadable', 0, 0]);
	bad.clear();
	await all.start();
	expect([all.found.length, all.finished]).toEqual([4, true]);
});

test('saved pins between unreadable ones: all of the unreadable ones are asked for again, and nothing comes twice', async () => {
	const ids = [LIVE[0], idOf(1), LIVE[1], LIVE[2], '5'];
	fakes.router.reply = { status: 200, body: '{"x":1}' };
	const fetch = new PinFetch(ids, 0);
	await fetch.start();
	expect([fetch.error?.kind, fetch.done, fetch.unreadable]).toEqual(['unreadable', 0, 0]);
	expect(askedFor()).toEqual(LIVE);
	fakes.router.reply = null;
	await fetch.start();
	expect(askedFor().slice(3)).toEqual([...LIVE, '5']);
	expect([fetch.finished, fetch.unreadable]).toEqual([true, 0]);
	expect(fetch.found.map((p) => p.id).sort()).toEqual([...ids].sort());
});

test('stopping keeps what was found and can go on', async () => {
	fakes.router.delayMs = 20;
	const fetch = new PinFetch(LIVE, 0);
	const run = fetch.start();
	await new Promise((r) => setTimeout(r, 30));
	fetch.stop();
	await run;
	expect([fetch.running, fetch.finished, fetch.error]).toEqual([false, false, null]);
	await fetch.start();
	expect(fetch.found.map((p) => p.id)).toEqual(LIVE);
});

test('paste.rs answers are told apart', async () => {
	expect((await getOldShare(URL_, never)).ids).toHaveLength(2);
	const messages: Record<number, RegExp> = { 404: /any more/, 206: /a part/, 503: /right now/, 200: /n't lead to a Pinfold/ };
	for (const [status, text] of Object.entries(messages)) {
		fakes.router.reply = { status: Number(status), body: 'x' };
		const e = await getOldShare(URL_, never).catch((e: unknown) => e);
		expect(e).toBeInstanceOf(ImportProblem);
		expect((e as Error).message).toMatch(text);
	}
	for (const [code, kind] of [['OFFLINE', 'offline'], ['TIMEOUT', 'timeout'], ['BLOCKED', 'route-blocked']] as const) {
		fakes.router.failWith = code;
		await expect(getOldShare(URL_, never)).rejects.toMatchObject({ kind });
	}
	fakes.router.failWith = 'ROUTE_DOWN';
	await expect(getOldShare(URL_, never)).rejects.toThrow("paste.rs can't be reached right now.");
	fakes.router.failWith = 'NOT_ALLOWED';
	await expect(getOldShare(URL_, never)).rejects.toBeInstanceOf(ImportProblem);
	expect(fakes.router.requests.every((r) => r.kind === 'legacy-share' && r.url === URL_)).toBe(true);
});

test('files: each problem has its own words, and an old share inside a file is known', async () => {
	expect(() => readFile('hello')).toThrow(/n't a Pinfold file/);
	expect(() => readFile('{"app":"pinfold","format":3}')).toThrow(/newer/);
	expect(() => readFile(JSON.stringify({ app: 'pinfold', format: 2, kind: 'collection', pins: Array(3001).fill(0) }))).toThrow(/more entries/);
	expect(readFile(JSON.stringify({ n: 'Old', p: ['1', 'e1_abc'] }))).toMatchObject({ kind: 'share', share: { ids: ['1'], skipped: 1 } });
	expect(await pickFile()).toBeNull();
	fakes.device.failWith = 'TOO_LARGE';
	await expect(pickFile()).rejects.toThrow(/too large/);
	fakes.device.failWith = 'CANCELLED';
	expect(await pickFile()).toBeNull();
});

test('a shared link brings the whole collection back without asking Pinterest', async () => {
	const { library } = await import('../../src/lib/data/library.svelte.ts');
	const { shareAsLink } = await import('../../src/routes/library/parts/jobs.ts');
	const { shareKeyIn } = await import('../../src/lib/data/share-link.ts');
	const pins = library.pins.map((s) => s.pin);
	const { id } = await library.createCollection('Kitchen', pins);
	await shareAsLink(library.collections.find((c) => c.id === id)!);
	const { text } = fakes.device.calls.at(-1)!.args as { text: string };
	const key = shareKeyIn(text)!;
	const preview = await getShared(key, never);
	expect([preview.name, preview.data.pins.map((p) => p.pin)]).toEqual(['Kitchen', pins]);
	expect(new Set(fakes.router.requests.map((r) => r.kind))).toEqual(new Set(['share']));
	await expect(getShared('A'.repeat(22), never)).rejects.toThrow('no longer there');
	fakes.router.reply = { status: 200, body: 'x'.repeat(60) };
	await expect(getShared(key, never)).rejects.toThrow('damaged');
});
