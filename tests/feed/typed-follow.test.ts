import { expect, test } from 'vitest';
import type { CannedReply, FakeSeed } from '../../src/lib/native/fake/index.ts';
import { started } from '../data/helpers.ts';

async function begin(seed: FakeSeed = {}) {
	const app = await started(seed);
	const { typedFollow } = await import('../../src/lib/feed/typed-follow.ts');
	const { router } = app.fakes;
	return { ...app, router, typed: (text: string) => typedFollow(text) };
}
const reply = (data: object): CannedReply => ({ status: 200, body: JSON.stringify({ resource_response: { status: 'success', data } }) });
const GONE: CannedReply = { status: 404, body: '{"resource_response":{"error":{"http_status":404,"code":40}}}' };
const leadsTo = (location: string, then: CannedReply | null = null) => ({ kind }: { kind: string }) =>
	kind === 'short-link' ? { status: 302, body: '', location } : then;

test('a topic is not looked up, and one of our own is recognized', async () => {
	const { typed, router } = await begin();
	expect(await typed(' small  garden paths ')).toMatchObject({ follow: { key: 'topic:small garden paths' } });
	expect(await typed('Ceramics')).toMatchObject({ follow: { topic: { name: 'ceramics' } } });
	expect(await typed('https://www.pinterest.com/search/pins/?q=linen')).toMatchObject({ follow: { key: 'topic:linen' } });
	expect(await typed('pinfold.deutsia.com/#dIoVFYPRRoZ2P_-l_v-Juw')).toEqual({ problem: 'This only works with the Pinterest link of a board or person.' });
	expect(await typed('cats @home')).toMatchObject({ follow: { kind: 'topic' } });
	expect(router.requests).toEqual([]);
});

test('an @name and links get the name and address Pinterest has', async () => {
	const { typed, router } = await begin();
	router.reply = reply({ username: 'Birch', full_name: 'Birch Studio' });
	expect(await typed('@birch')).toMatchObject({ follow: { key: 'person:birch', person: { name: 'Birch Studio' } } });
	expect(await typed('https://pinterest.com/birch/')).toMatchObject({ follow: { key: 'person:birch' } });
	router.reply = reply({ id: '7', name: 'Small gardens', url: '/willow/small-gardens/', owner: { username: 'willow' } });
	expect(await typed('https://www.pinterest.com/willow/small-gardens/')).toMatchObject({ follow: { board: { id: '7', name: 'Small gardens' } } });
	router.handler = leadsTo('https://www.pinterest.com/willow/small-gardens/');
	expect(await typed('https://pin.it/abc')).toMatchObject({ follow: { key: 'board:willow/small-gardens' } });
});

test('what does not exist is refused, but without an answer it is followed as typed', async () => {
	const { typed, router } = await begin();
	router.reply = GONE;
	expect(await typed('@nobody')).toEqual({ problem: 'There is no @nobody on Pinterest.' });
	expect(await typed('https://www.pinterest.com/willow/gone/')).toEqual({ problem: "This board was removed, or it isn't public." });
	router.failWith = 'OFFLINE';
	expect(await typed('@birch')).toMatchObject({ follow: { key: 'person:birch', person: { name: '' } } });
	expect(await typed('https://pin.it/abc')).toEqual({ problem: "pin.it/abc couldn't be opened. No connection." });
});

test('what starts with @ but cannot be a name is not taken for a topic', async () => {
	const { typed, router } = await begin();
	for (const text of ['@Mara Lind', '@jean.luc']) {
		expect(await typed(text)).toEqual({ problem: 'An @name has no spaces or dots. You can also paste a link to the person.' });
	}
	expect(await typed('@')).toEqual({ problem: 'Type a topic or a name, or paste a link.' });
	expect(router.requests).toEqual([]);
});

test('a link to a picture says so and offers it, also behind a short link', async () => {
	const { typed, router } = await begin();
	const picture = { problem: expect.stringContaining('opens a picture'), pin: '1234' };
	expect(await typed('https://www.pinterest.com/pin/1234/')).toEqual(picture);
	router.handler = leadsTo('https://www.pinterest.com/pin/1234/');
	expect(await typed('pin.it/abc')).toEqual(picture);
	router.handler = leadsTo('https://example.com/');
	expect(await typed('pin.it/abc')).toEqual({ problem: "Pinfold can't open where this link leads." });
	expect(await typed('https://example.com/')).toMatchObject({ problem: expect.stringContaining('only works') });
	expect(await typed(' ')).toMatchObject({ problem: expect.stringContaining('Type a topic') });
});

test('with an instance on nothing is asked of Pinterest', async () => {
	const { typed, router } = await begin({ route: { config: { mode: 'instance', base: 'https://pics.example.org', images: 'query' } } });
	expect(await typed('@birch')).toMatchObject({ follow: { key: 'person:birch' } });
	expect(await typed('https://pin.it/abc')).toEqual({ problem: "Short links don't work with an instance.", off: true });
	expect(router.requests).toEqual([]);
});

test('what is followed already is said without asking', async () => {
	const { typed, router, follows, followKit } = await begin();
	await follows.toggle(followKit.followPerson({ username: 'Birch', name: 'Birch', avatar: null }));
	expect(await typed('@birch')).toEqual({ problem: 'You follow this already.' });
	expect(router.requests).toEqual([]);
});
