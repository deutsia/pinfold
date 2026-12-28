// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import { history as viewed } from '../../src/lib/data/history.svelte.ts';
import { library } from '../../src/lib/data/library.svelte.ts';
import { settings } from '../../src/lib/data/settings.svelte.ts';
import { clearScreens } from '../../src/lib/list/index.ts';
import { fakes } from '../../src/lib/native/fake/index.ts';
import { Router } from '../../src/lib/native/index.ts';
import { forgetAnswers } from '../../src/lib/pin/details.svelte.ts';
import PinScreen from '../../src/lib/pin/PinScreen.svelte';
import { overlay } from '../../src/lib/ui/index.ts';
import { messages } from '../../src/lib/ui/toast.svelte.ts';
import { samplePin } from './sample.ts';

Element.prototype.animate = function () {
	const a = { cancel() {}, onfinish: null as null | (() => void), currentTime: 0, startTime: 0, playState: 'finished' };
	queueMicrotask(() => a.onfinish?.());
	return a as unknown as Animation;
};
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });

const NUMBER = '23292123068924021';

beforeEach(() => {
	fakes.reset();
	forgetAnswers();
	clearScreens();
});
afterEach(async () => {
	while (overlay.pop());
	messages.dismiss();
	for (const s of [...library.pins]) await library.remove([s.pin.id]);
	await viewed.clear();
	await settings.set({ history: 'off', askBeforeOpening: true, lessData: false, loopShort: true, reduceMotion: false });
	delete document.documentElement.dataset.motion;
});

/** The collection sheet takes itself off the page 400 ms after closing. The page must still be there then. */
afterAll(() => new Promise((done) => setTimeout(done, 500)));

const open = (change = {}) => {
	const pin = samplePin(change);
	return { pin, ...render(PinScreen, { id: pin.id, given: pin }) };
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const said = () => messages.current?.text;

test('save, then choose a collection; a failed save says so and is not shown as saved', async () => {
	const { pin } = open();
	fakes.store.failWrites = 'STORAGE_FULL';
	await fireEvent.click(button('Save'));
	await waitFor(() => expect(said()).toBe("Not saved. The phone's storage is full."));
	expect(button('Save')).toBeTruthy();
	fakes.store.failWrites = null;
	await fireEvent.click(button('Save'));
	await waitFor(() => expect(library.isSaved(pin.id)).toBe(true));
	await fireEvent.click(button('Saved. Add to collection'));
	expect(await screen.findByRole('dialog', { name: 'New collection' })).toBeTruthy();
});

test('person, board and website: names lead on, the website asks first and shows no tracking parts', async () => {
	open();
	expect(screen.getByRole('link', { name: 'Studio Alder' }).getAttribute('href')).toBe('/person/alder');
	expect(screen.getByRole('link', { name: 'Spring table' }).getAttribute('href')).toBe('/board/alder/spring-table');
	await fireEvent.click(button('Open example.com'));
	const sheet = screen.getByRole('dialog', { name: 'Open this website?' });
	expect(sheet.textContent).toContain('https://www.example.com/tulips?id=7');
	expect(sheet.textContent).not.toContain('utm');
	expect(fakes.device.calls).toEqual([]);
	await fireEvent.click(within(sheet).getByRole('button', { name: 'Open in browser' }));
	expect(fakes.device.calls).toEqual([{ method: 'openExternal', args: { url: 'https://www.example.com/tulips?id=7' } }]);
});

test('without the question a website opens at once', async () => {
	await settings.set({ askBeforeOpening: false });
	open();
	await fireEvent.click(button('Open example.com'));
	expect(fakes.device.calls.map((c) => c.method)).toEqual(['openExternal']);
});

test('share gives the picture, with its title and the link of a number only', async () => {
	const args = async (change: object) => {
		fakes.device.calls.length = 0;
		const view = open(change);
		await fireEvent.click(button('Share'));
		await waitFor(() => expect(fakes.device.calls).toHaveLength(1));
		view.unmount();
		return fakes.device.calls[0];
	};
	expect(await args({ id: NUMBER })).toMatchObject({ method: 'shareImage', args: { text: expect.stringMatching(`^[^\n]+\nhttps://www.pinterest.com/pin/${NUMBER}/$`) } });
	expect(await args({ title: '' })).toMatchObject({ method: 'shareImage', args: { text: undefined } });
	expect(await args({ id: NUMBER, title: '' })).toMatchObject({ method: 'shareImage', args: { text: `https://www.pinterest.com/pin/${NUMBER}/` } });
});

test('links are copied through the phone, not through the clipboard of the page, and without tracking parts', async () => {
	open({ id: NUMBER });
	const copied = async (name: RegExp) => {
		fakes.device.calls.length = 0;
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		await fireEvent.click(button('More actions'));
		await fireEvent.click(await screen.findByRole('button', { name }));
		await waitFor(() => expect(fakes.device.calls).toHaveLength(1));
		return fakes.device.calls[0];
	};
	expect(await copied(/^Copy Pinterest link/)).toEqual({ method: 'copyText', args: { text: `https://www.pinterest.com/pin/${NUMBER}/` } });
	expect(await copied(/^Copy website link/)).toEqual({ method: 'copyText', args: { text: 'https://www.example.com/tulips?id=7' } });
});

test('a very long title is text, not a heading; every page has one h1', () => {
	const title = 'Mix the flour with water. '.repeat(8).trim();
	open({ title });
	expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Five tulips in a brown jug']);
	expect(screen.getByText(title).tagName).toBe('P');
});

test('a video plays with sound; a failure offers another try; an instance says that it cannot', async () => {
	const video = { url: 'https://v1.pinimg.com/a.mp4', type: 'mp4' as const, durationMs: 17_000, w: 720, h: 1280 };
	open({ video });
	expect(screen.getByText('0:17')).toBeTruthy();
	expect(screen.queryByRole('button', { name: 'Open picture full screen' })).toBeNull();
	fakes.player.failWith = 'PLAYBACK';
	await fireEvent.click(button('Play video'));
	expect((await screen.findByRole('alert')).textContent).toContain("This video didn't load.");
	fakes.player.failWith = null;
	await fireEvent.click(button('Try again'));
	await waitFor(() => expect(fakes.player.played).toEqual([video.url]));
	expect(screen.queryByRole('alert')).toBeNull();

	await Router.setRoute({ config: { mode: 'instance', base: 'https://binternet.example.org', images: 'query' } });
	await fireEvent.click(button('Play video'));
	expect((await screen.findByRole('alert')).textContent).toContain("Videos don't work with an instance.");
	expect(button('Turn off the instance')).toBeTruthy();
	expect(screen.queryByRole('link', { name: 'Instance settings' })).toBeNull();
	await Router.block({ reason: 'damaged' });
});

test('with a damaged instance setting the video says so', async () => {
	await Router.block({ reason: 'unset' });
	open({ video: { url: 'https://v1.pinimg.com/a.m3u8', type: 'hls', durationMs: 0, w: 0, h: 0 } });
	await fireEvent.click(button('Play video'));
	expect((await screen.findByRole('alert')).textContent).toContain('Pictures are paused.');
});

test('a GIF moves by itself, but waits for a tap with reduced motion', async () => {
	const gif = { url: 'https://i.pinimg.com/originals/aa/bb/cc/sample1.gif', w: 240, h: 240 };
	const shows = (view: ReturnType<typeof open>) => [...view.container.querySelectorAll('.stage img')].map((i) => i.getAttribute('src'));
	const first = open({ gif });
	await waitFor(() => expect(shows(first).some((s) => s?.endsWith('.gif'))).toBe(true));
	await fireEvent.click(button('Stop the movement'));
	await waitFor(() => expect(shows(first).some((s) => s?.endsWith('.gif'))).toBe(false));
	first.unmount();

	document.documentElement.dataset.motion = 'reduced';
	const still = open({ gif });
	await waitFor(() => expect(shows(still)).toHaveLength(1));
	expect(shows(still)[0]).toMatch(/\.jpg$/);
	await fireEvent.click(button('Play the moving picture'));
	await waitFor(() => expect(shows(still).some((s) => s?.endsWith('.gif'))).toBe(true));
});

test('more actions: copy, hide, and all pictures of a pin with the true number that was saved', async () => {
	const other = (n: number) => ({ sizes: [{ url: `https://i.pinimg.com/736x/aa/bb/cc/other${n}.jpg`, w: 736, h: 736 }], original: null });
	const cover = samplePin().image;
	open({ slides: [cover, other(1), other(2)] });
	await fireEvent.click(button('More actions'));
	await fireEvent.click(button('Copy picture 1'));
	expect(fakes.device.calls.map((c) => c.method)).toEqual(['copyImage']);
	await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
	await fireEvent.click(button('More actions'));
	await fireEvent.click(button('Download all 3 pictures'));
	await waitFor(() => expect(said()).toBe('Downloaded all 3.'));
	const saved = fakes.device.calls.filter((c) => c.method === 'saveMedia').map((c) => (c.args as { urls: string[] }).urls);
	expect(saved.map((u) => u.at(-1))).toEqual([cover.sizes[0].url, other(1).sizes[0].url, other(2).sizes[0].url]);

	messages.current!.action!.run();
	expect(fakes.device.calls.at(-1)).toEqual({ method: 'openMedia', args: { uri: 'content://media/external_primary/images/media/4' } });

	fakes.device.failWith = 'STORAGE_FULL';
	await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
	await fireEvent.click(button('More actions'));
	await fireEvent.click(button('Download all 3 pictures'));
	await waitFor(() => expect(said()).toBe("Not downloaded. The phone's storage is full."));
	expect(messages.current?.pins).toHaveLength(1);
	fakes.device.failWith = null;
	messages.current!.action!.run();
	await waitFor(() => expect(said()).toBe('Downloaded all 3.'));
});

test('a pin without a usable picture says so and keeps its text', () => {
	open({ image: { sizes: [{ url: '', w: 0, h: 0 }], original: null }, id: 'old_0123456789abcdef' });
	expect(screen.getByText('Picture missing')).toBeTruthy();
	expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Tulips in a stoneware jug');
	expect(screen.queryByRole('button', { name: 'Download picture' })).toBeNull();
});

test('the history gets the pin once, and nothing when it is off', async () => {
	const off = open();
	await waitFor(() => expect(fakes.router.requests.length).toBeGreaterThan(0));
	expect(viewed.entries).toEqual([]);
	off.unmount();
	// Here every screen has the same key, because there is no shell.
	clearScreens();
	await settings.set({ history: 'keep' });
	const { pin } = open({ id: NUMBER });
	await waitFor(() => expect(screen.getByText('Example description')).toBeTruthy());
	expect(viewed.entries.map((e) => e.pin.id)).toEqual([pin.id]);
});

test('an id that Pinterest cannot look up is explained, and nothing is asked', () => {
	render(PinScreen, { id: 'e1_abcdefghijklmnop' });
	expect(screen.getByText(/can't be opened from a link/)).toBeTruthy();
	expect(fakes.router.requests).toEqual([]);
});

test('a picture from an instance has no words to go by, and the screen says why nothing similar is shown', () => {
	open({ id: `img_${'a'.repeat(32)}`, title: '', description: '', alt: '', tags: [], board: null });
	expect(screen.getByRole('heading', { name: 'More like this' })).toBeTruthy();
	expect(screen.getByText(/^Binternet instances don't send/)).toBeTruthy();
});
