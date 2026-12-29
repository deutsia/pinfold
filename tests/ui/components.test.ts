// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { createRawSnippet, tick } from 'svelte';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ApiError, type Pin } from '../../src/lib/api/types.ts';
import { history as viewed } from '../../src/lib/data/history.svelte.ts';
import { hidden } from '../../src/lib/data/hidden.svelte.ts';
import { library } from '../../src/lib/data/library.svelte.ts';
import { settings } from '../../src/lib/data/settings.svelte.ts';
import { fakes } from '../../src/lib/native/fake/index.ts';
import { Device } from '../../src/lib/native/index.ts';
import {
	CollectionPicker, Field, hidePin, LinkSheet, messages, overlay, Picture, pictureTrouble, PinActions, PinTile, offerUndo, savePin, sharePin, copyPicture, downloadEach, downloadPin, unhide, unsave, pinterestLink, Sheet, State, Switch, toast
} from '../../src/lib/ui/index.ts';
import { onlyPicture } from '../../src/lib/pin/merge.ts';
import { samplePin } from './kit/data.ts';

// jsdom has no animations; this one ends at once.
Element.prototype.animate = function () {
	const a = { cancel() {}, onfinish: null as null | (() => void), currentTime: 0, startTime: 0, playState: 'finished' };
	queueMicrotask(() => a.onfinish?.());
	return a as unknown as Animation;
};

beforeEach(() => fakes.reset());
afterEach(async () => {
	vi.restoreAllMocks();
	while (overlay.pop());
	while (messages.current) messages.dismiss();
	for (const s of [...library.pins]) await library.remove([s.pin.id]);
	for (const c of [...library.collections]) await library.deleteCollection(c.id);
	for (const p of [...hidden.pins]) await hidden.unhide('pin', p.id);
	document.body.replaceChildren();
});

const text = (html: string) => createRawSnippet(() => ({ render: () => html }));

test('a sheet opened again while it slides out works, and goes with the screen that opened it', async () => {
	let end: null | (() => void) = null;
	const animate = vi.spyOn(Element.prototype, 'animate').mockImplementation(function () {
		const a = { cancel() {}, onfinish: null as null | (() => void), currentTime: 0, startTime: 0, playState: 'running' };
		end = () => a.onfinish?.();
		return a as unknown as Animation;
	});
	const view = render(Sheet, { title: 'Actions', onclose() {}, children: text('<button>Inside</button>'), open: true });
	const dialog = () => document.querySelector('[role=dialog]');
	await view.rerender({ open: false });
	expect(dialog()?.hasAttribute('inert')).toBe(true);
	await view.rerender({ open: true });
	expect(dialog()?.hasAttribute('inert')).toBe(false);
	expect(document.activeElement).toBe(dialog());
	expect(overlay.depth).toBe(1);
	view.unmount();
	await tick();
	expect(dialog()).toBe(null);
	expect(overlay.depth).toBe(0);
	expect(end).not.toBe(null);
	animate.mockRestore();
});

test('a sheet takes the focus, blocks the page, closes by back and Escape, and returns the focus', async () => {
	const before = document.createElement('button');
	document.body.append(before);
	before.focus();
	const onclose = vi.fn();
	const props = { title: 'Actions', onclose, children: text('<button>Inside</button>') };
	const view = render(Sheet, { ...props, open: false });
	expect(overlay.depth).toBe(0);

	await view.rerender({ open: true });
	const dialog = screen.getByRole('dialog', { name: 'Actions' });
	expect(document.activeElement).toBe(dialog);
	expect(overlay.depth).toBe(1);
	expect(before.hasAttribute('inert')).toBe(true);
	expect(dialog.parentElement).toBe(document.body);

	await fireEvent.keyDown(within(dialog).getByText('Inside'), { key: 'Escape' });
	expect(onclose).toHaveBeenCalledTimes(1);
	expect(overlay.pop()).toBe(true);
	expect(onclose).toHaveBeenCalledTimes(2);

	await view.rerender({ open: false });
	expect(before.hasAttribute('inert')).toBe(false);
	expect(document.activeElement).toBe(before);
	expect(overlay.depth).toBe(0);
	expect(overlay.pop()).toBe(false);
	await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

test('a late event of a picture that scrolled away neither counts for the next one nor stops the others', async () => {
	vi.useFakeTimers();
	const seen: ((near: boolean) => void)[] = [];
	vi.stubGlobal('IntersectionObserver', class {
		constructor(private readonly tell: IntersectionObserverCallback) {}
		observe(target: Element) {
			seen.push((isIntersecting) => this.tell([{ target, isIntersecting } as IntersectionObserverEntry], this as never));
		}
		unobserve() {}
	});
	const settled = () => vi.advanceTimersByTimeAsync(10);
	try {
		// One more round than there are places in the queue.
		for (let n = 0; n < 7; n++) {
			const view = render(Picture, { set: samplePin(50 + n).image, width: 168, quiet: true });
			const near = seen.at(-1)!;
			near(true);
			await settled();
			const old = view.container.querySelector('img')!;
			near(false);
			await settled();
			near(true);
			await settled();
			const now = view.container.querySelector('img')!;
			expect(now).not.toBe(old);
			await fireEvent.error(old);
			expect(now.isConnected).toBe(true);
			await fireEvent.error(now);
			await fireEvent.error(now);
			view.unmount();
			await vi.advanceTimersByTimeAsync(5000);
		}
		const last = render(Picture, { set: samplePin(60).image, width: 168 });
		seen.at(-1)!(true);
		await settled();
		expect(last.container.querySelector('img')).not.toBeNull();
	} finally {
		vi.unstubAllGlobals();
		vi.useRealTimers();
	}
});

test('with two sheets, back closes the inner one first and only the inner one is usable', async () => {
	const [outer, inner] = [vi.fn(), vi.fn()];
	const a = render(Sheet, { open: true, title: 'Outer', onclose: outer, children: text('<i>a</i>') });
	const b = render(Sheet, { open: true, title: 'Inner', onclose: inner, children: text('<i>b</i>') });
	await tick();
	expect(document.querySelector('[role=dialog][inert]')?.textContent).toContain('Outer');
	overlay.pop();
	expect([inner.mock.calls.length, outer.mock.calls.length]).toEqual([1, 0]);
	await b.rerender({ open: false });
	expect(screen.getByRole('dialog', { name: 'Outer' }).hasAttribute('inert')).toBe(false);
	a.unmount();
	expect(document.documentElement.style.overflow).toBe('');
});

test('one message at a time for 5 s, one that waits for an answer until the user goes on', async () => {
	vi.useFakeTimers();
	try {
		toast('First');
		toast('Second');
		await tick();
		expect(document.body.textContent).not.toContain('First');
		await vi.advanceTimersByTimeAsync(4900);
		expect(document.querySelector('.toast')?.textContent).toContain('Second');
		expect(document.querySelector('[role=status]')?.textContent).toBe('Second');
		await vi.advanceTimersByTimeAsync(200);
		expect(document.querySelector('.toast')).toBeNull();
		// Two lines and a button take longer to read.
		toast('Downloaded', { label: 'Open', run() {}, offer: true }, { sub: 'Folder' });
		await vi.advanceTimersByTimeAsync(7900);
		expect(messages.current?.text).toBe('Downloaded');
		await vi.advanceTimersByTimeAsync(200);
		expect(messages.current).toBeNull();
		const run = vi.fn();
		toast('Third', { label: 'Undo', run });
		await vi.advanceTimersByTimeAsync(9900);
		messages.pass();
		await vi.advanceTimersByTimeAsync(60_000);
		// A short one in between does not take the way back away.
		toast('Fourth');
		await vi.advanceTimersByTimeAsync(5100);
		expect(messages.current?.text).toBe('Third');
		(document.querySelector('.toast button') as HTMLElement).click();
		await tick();
		expect(run).toHaveBeenCalledOnce();
		expect(document.querySelector('.toast')).toBeNull();

		toast('Fifth', { label: 'Undo', run });
		await tick();
		(document.querySelector('.toast [aria-label="Close message"]') as HTMLElement).click();
		await tick();
		expect(run).toHaveBeenCalledOnce();
		expect(document.querySelector('.toast')).toBeNull();
	} finally {
		vi.useRealTimers();
	}
});

test('a message goes when the user goes on, but not when it came with the move or can take something back', async () => {
	vi.useFakeTimers();
	const text = () => messages.current?.text;
	try {
		toast('Copied');
		messages.pass();
		expect(text()).toBe('Copied');
		await vi.advanceTimersByTimeAsync(800);
		messages.pass();
		expect(text()).toBeUndefined();
		toast('Saved', { label: 'Add to collection', run() {}, offer: true });
		await vi.advanceTimersByTimeAsync(5100);
		expect(text()).toBeUndefined();
		toast('Picture hidden', { label: 'Undo', run() {} });
		await vi.advanceTimersByTimeAsync(5100);
		messages.pass();
		expect(text()).toBe('Picture hidden');
		await vi.advanceTimersByTimeAsync(5100);
		expect(text()).toBe('Picture hidden');
		messages.pass();
		expect(text()).toBeUndefined();
	} finally {
		messages.dismiss();
		vi.useRealTimers();
	}
});

test('saving from the page of a picture offers nothing, but tells the first time how to save from a list', async () => {
	messages.dismiss();
	await savePin(samplePin(1), false);
	expect(messages.current).toMatchObject({ text: 'Saved to your Library', action: null });
	expect(messages.current?.sub).toMatch(/touch and hold/);
	await savePin(samplePin(2), false);
	expect(messages.current?.sub).toBeUndefined();
	await savePin(samplePin(3));
	expect(messages.current?.action?.label).toBe('Add to collection');
});

test('several pictures in a row that fail are noticed, one that loads ends it', () => {
	const said = () => [pictureTrouble.many, pictureTrouble.none];
	pictureTrouble.report(true);
	for (let i = 0; i < 2; i++) pictureTrouble.report(false);
	expect(said()).toEqual([false, false]);
	pictureTrouble.report(false);
	expect(said()).toEqual([true, false]);
	pictureTrouble.report(true);
	expect(said()).toEqual([false, false]);
});

test('fields ask the keyboard not to learn, name themselves and tie the error to the input', async () => {
	const onsubmit = vi.fn();
	const view = render(Field, { label: 'Search pictures', type: 'search', value: 'jug', onsubmit });
	const input = screen.getByRole('searchbox', { name: 'Search pictures' });
	for (const [k, v] of [['autocomplete', 'off'], ['autocorrect', 'off'], ['autocapitalize', 'off'], ['spellcheck', 'false']]) {
		expect(input.getAttribute(k)).toBe(v);
	}
	await fireEvent.keyDown(input, { key: 'Enter' });
	expect(onsubmit).toHaveBeenCalledWith('jug');
	// The search key of a phone keyboard comes while the last word is still being composed.
	await fireEvent.keyDown(input, { key: 'Enter', keyCode: 13, isComposing: true });
	expect(onsubmit).toHaveBeenCalledTimes(2);
	await fireEvent.keyDown(input, { key: 'Enter', keyCode: 229, isComposing: true });
	expect(onsubmit).toHaveBeenCalledTimes(2);
	await fireEvent.click(screen.getByRole('button', { name: 'Clear the field' }));
	expect((input as HTMLInputElement).value).toBe('');
	await view.rerender({ error: 'Bad address' });
	expect(document.getElementById(input.getAttribute('aria-describedby')!)?.textContent).toBe('Bad address');
	expect(input.getAttribute('aria-invalid')).toBe('true');
});

test('a switch moves only when the setting has changed', async () => {
	const onchange = vi.fn();
	const view = render(Switch, { label: 'App lock', checked: false, onchange });
	const s = screen.getByRole('switch', { name: 'App lock' });
	await fireEvent.click(s);
	expect(onchange).toHaveBeenCalledWith(true);
	expect(s.getAttribute('aria-checked')).toBe('false');
	await view.rerender({ checked: true });
	expect(s.getAttribute('aria-checked')).toBe('true');
});

test('states: unreadable is not empty, a silent instance is named, offline retries by itself', async () => {
	const onretry = vi.fn();
	const view = render(State, { error: new ApiError('unreadable', 200), onretry });
	expect((await screen.findByRole('alert')).textContent).toContain("couldn't read what Pinterest sent");
	expect(screen.getByRole('button', { name: 'Copy details' })).toBeTruthy();

	const { Router } = await import('../../src/lib/native/index.ts');
	await Router.setRoute({ config: { mode: 'instance', base: 'http://name.i2p' } });
	await view.rerender({ error: new ApiError('route-down') });
	await waitFor(() => expect(screen.getByRole('alert').textContent).toContain("The instance isn't answering. Check that your I2P app is running"));
	expect(screen.getByRole('link', { name: 'Instance settings' }).getAttribute('href')).toBe('/settings/instance');

	await fireEvent(window, new Event('online'));
	expect(onretry).not.toHaveBeenCalled();
	await view.rerender({ error: new ApiError('offline') });
	await fireEvent(window, new Event('online'));
	expect(onretry).toHaveBeenCalledOnce();

	await view.rerender({ error: new ApiError('refused', 429, 60_000) });
	expect((screen.getByRole('button', { name: /Try again in/ }) as HTMLButtonElement).disabled).toBe(true);
	await view.rerender({ error: new ApiError('timeout') });
	const again = () => screen.getByRole('button', { name: 'Try again' });
	await waitFor(() => expect(again().getAttribute('aria-busy')).toBeNull());
	await fireEvent.click(again());
	await fireEvent.click(again());
	expect(onretry).toHaveBeenCalledTimes(2);
	expect(again().getAttribute('aria-busy')).toBe('true');
	await waitFor(() => expect(again().getAttribute('aria-busy')).toBeNull());

	await view.rerender({ error: null, empty: { text: 'Nothing for "x".' } });
	expect(screen.getByRole('status').textContent).toContain('Nothing for');
});

test('waiting for 8 seconds offers Cancel', async () => {
	vi.useFakeTimers();
	try {
		const oncancel = vi.fn();
		render(State, { loading: true, oncancel });
		await vi.advanceTimersByTimeAsync(7900);
		expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
		await vi.advanceTimersByTimeAsync(200);
		await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(oncancel).toHaveBeenCalledOnce();
	} finally {
		vi.useRealTimers();
	}
});

test('a picture tries twice more, the last time in another size, then waits for a tap', async () => {
	vi.useFakeTimers();
	try {
		const { container } = render(Picture, { set: samplePin(1).image, width: 168, alt: 'Jug' });
		const seen: (string | null)[] = [];
		const fail = async () => {
			const img = container.querySelector('img')!;
			seen.push(img.getAttribute('src'));
			await fireEvent.error(img);
			expect(container.querySelector('img')).toBeNull();
			await vi.advanceTimersByTimeAsync(3000);
		};
		await vi.advanceTimersByTimeAsync(0);
		for (let i = 0; i < 3; i++) await fail();
		expect(seen).toEqual([236, 236, 736].map((w) => `/_pf/i.pinimg.com/${w}x/aa/bb/cc/sample1.jpg`));
		await fireEvent.click(screen.getByRole('button', { name: /Tap to retry/ }));
		await vi.advanceTimersByTimeAsync(0);
		const img = container.querySelector('img')!;
		Object.defineProperty(img, 'naturalWidth', { value: 236 });
		await fireEvent.load(img);
		expect(img.className).toMatch(/shown/);
		expect(screen.queryByRole('button')).toBeNull();
	} finally {
		vi.useRealTimers();
	}
});

test('six pictures load at the same time; leaving gives the place to the next', async () => {
	const views = Array.from({ length: 9 }, (_, i) => render(Picture, { set: samplePin(20 + i).image, width: 168 }));
	const loading = () => document.querySelectorAll('img').length;
	await waitFor(() => expect(loading()).toBe(6));
	views[0].unmount();
	await waitFor(() => expect(loading()).toBe(6));
	expect(views[6].container.querySelector('img')).not.toBeNull();
	expect(views[7].container.querySelector('img')).toBeNull();
	for (const v of views.slice(1)) v.unmount();
	const after = render(Picture, { set: samplePin(40).image, width: 168 });
	await waitFor(() => expect(after.container.querySelector('img')).not.toBeNull());
});

test('an address outside the picture hosts is never used', async () => {
	const { container } = render(Picture, { set: { sizes: [{ url: 'https://evil.example/a.jpg', w: 1, h: 1 }], original: null } });
	await tick();
	expect(container.querySelector('img')).toBeNull();
	expect(container.textContent).toContain('Picture missing');
});

test('a tile is a named link; long press opens the actions and swallows the click after it', async () => {
	vi.useFakeTimers();
	try {
		const [onopen, onmenu] = [vi.fn(), vi.fn()];
		const pin = samplePin(3);
		render(PinTile, { pin, onopen, onmenu, width: 168 });
		const link = screen.getByRole('link', { name: 'Three towers, number 4, video, 20 seconds' });
		expect(link.getAttribute('href')).toBe(`/pin/${pin.id}`);
		await fireEvent.click(link, { detail: 1 });
		expect(onopen).toHaveBeenCalledWith(pin);

		await fireEvent.pointerDown(link, { isPrimary: true, button: 0 });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.contextMenu(link);
		await fireEvent.pointerUp(link);
		await fireEvent.click(link, { detail: 1 });
		expect(onmenu).toHaveBeenCalledTimes(1);
		expect(onopen).toHaveBeenCalledTimes(1);
		await fireEvent.click(link, { detail: 1 });
		expect(onopen).toHaveBeenCalledTimes(2);

		await fireEvent.click(screen.getByRole('button', { name: 'Actions for Three towers, number 4' }));
		expect(onmenu).toHaveBeenCalledTimes(2);
	} finally {
		vi.useRealTimers();
	}
});

test('the tile follows the library, wherever the pin was saved', async () => {
	const pin = samplePin(1);
	const { container } = render(PinTile, { pin, onopen() {}, onmenu() {}, width: 168 });
	expect(container.querySelector('.saved')).toBeNull();
	await library.save(pin);
	await tick();
	expect(container.querySelector('.saved')).not.toBeNull();
	expect(screen.getByRole('link').getAttribute('aria-label')).toMatch(/, saved$/);
});

test('a save that fails says so and shows nothing as saved', async () => {
	vi.spyOn(library, 'save').mockResolvedValue({ ok: false, reason: 'full' });
	expect(await savePin(samplePin(1))).toBe(false);
	await tick();
	expect(document.querySelector('.toast')?.textContent).toContain("Not saved. The phone's storage is full.");
	expect(library.isSaved(samplePin(1).id)).toBe(false);
});

test('the actions sheet saves, hides and offers Undo; the row changes with the state', async () => {
	const pin = samplePin(1);
	const onclose = vi.fn();
	const view = render(PinActions, { pin, onclose });
	await tick();
	expect(screen.getByRole('button', { name: 'Hide everything from Birch' })).toBeTruthy();
	await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
	await waitFor(() => expect(library.isSaved(pin.id)).toBe(true));
	expect(onclose).toHaveBeenCalled();
	expect(screen.getByRole('button', { name: 'Add to collection or unsave' })).toBeTruthy();
	expect(screen.getByRole('button', { name: 'Saved. Add to collection' })).toBeTruthy();
	await fireEvent.click(screen.getByRole('button', { name: 'Hide this picture' }));
	await waitFor(() => expect(hidden.allows(pin)).toBe(false));
	await fireEvent.click(await screen.findByText('Undo'));
	expect(hidden.allows(pin)).toBe(true);
	await view.rerender({ canHide: false });
	expect(screen.queryByText('Hide this picture')).toBeNull();
});

test('hiding several is one message, and Undo shows all of them again', async () => {
	const pins = [samplePin(1), samplePin(2)];
	for (const pin of pins) expect(await hidePin(pin)).toBe(true);
	expect(messages.current).toMatchObject({ text: '2 pictures hidden', sub: 'Listed in Settings, Hidden' });
	expect(messages.current?.pins).toBeUndefined();
	messages.current!.action!.run();
	await waitFor(() => expect(pins.every(hidden.allows)).toBe(true));
});

test('a message goes once something else has settled it', async () => {
	const [a, b] = [samplePin(1), samplePin(2)];
	const text = () => messages.current?.text;
	fakes.device.failWith = 'OFFLINE';
	await downloadPin(a);
	expect(text()).toBe('Not downloaded. No connection.');
	fakes.device.failWith = null;
	await downloadPin(a);
	expect(text()).toBe('Downloaded');
	await tick();
	messages.dismiss();
	expect(text()).toBeUndefined();

	for (const pin of [a, b]) await savePin(pin);
	await unsave([a, b]);
	expect(text()).toBe('Unsaved 2 pictures');
	await library.save(a);
	await tick();
	expect(messages.current).toMatchObject({ text: 'Unsaved', pins: [b] });
	await library.save(b);
	await tick();
	expect(text()).toBeUndefined();

	await hidePin(a);
	await unhide('pin', a.id);
	await tick();
	expect(text()).toBeUndefined();
});

test('a failure does not take away the Undo from before', async () => {
	const [a, b] = [samplePin(1), samplePin(2)];
	await library.save(a);
	await unsave([a]);
	fakes.device.failWith = 'OFFLINE';
	await downloadPin(b);
	await sharePin(b);
	expect(messages.current?.text).toBe('Not shared. No connection.');
	messages.dismiss();
	expect(messages.current?.text).toBe('Unsaved');
	messages.current!.action!.run();
	await waitFor(() => expect(library.isSaved(a.id)).toBe(true));
});

test('a download says where it is and opens the file; what goes wrong then is told', async () => {
	const pin = samplePin(1);
	await downloadPin(pin);
	const open = messages.current!.action!;
	expect(messages.current).toMatchObject({ text: 'Downloaded', sub: 'In the folder Pictures/Pinfold', action: { label: 'Open', offer: true } });
	open.run();
	expect(fakes.device.calls.at(-1)).toEqual({ method: 'openMedia', args: { uri: 'content://media/external_primary/images/media/1' } });
	for (const [code, text, sub] of [
		['NO_APP', 'No app on this phone can do that.', 'In the folder Pictures/Pinfold'],
		['GONE', 'This file is no longer on your phone.', undefined]
	] as const) {
		fakes.device.failWith = code;
		open.run();
		await waitFor(() => expect(messages.current?.text).toBe(text));
		expect(messages.current?.sub).toBe(sub);
		expect(messages.current?.action).toBeNull();
	}
	fakes.device.failWith = 'IO';
	open.run();
	await waitFor(() => expect(messages.current).toMatchObject({ text: "That didn't work. Try again.", action: { label: 'Open', offer: true } }));
	fakes.device.failWith = null;

	// Android 8 and 9 may not say where the file is in time.
	vi.spyOn(Device, 'saveMedia').mockResolvedValue({ name: 'a.jpg', bytes: 1, usedIndex: 0, folder: 'Pictures/Pinfold' });
	await downloadPin(pin);
	expect(messages.current).toMatchObject({ text: 'Downloaded', sub: 'In the folder Pictures/Pinfold', action: null });
});

test('a slow download is there until it is done, also after other messages and on other screens', async () => {
	vi.useFakeTimers();
	const text = () => messages.current?.text;
	try {
		fakes.device.slowMs = 60_000;
		void downloadPin(samplePin(1));
		await vi.advanceTimersByTimeAsync(20_000);
		messages.pass();
		expect(text()).toBe('Downloading');
		void downloadPin(samplePin(2));
		toast('Copied');
		await vi.advanceTimersByTimeAsync(5100);
		expect(text()).toBe('Downloading');
		await vi.advanceTimersByTimeAsync(35_000);
		expect(text()).toBe('Downloaded');
		// The second one goes on.
		await vi.advanceTimersByTimeAsync(9000);
		expect(text()).toBe('Downloading');
		await vi.advanceTimersByTimeAsync(11_000);
		expect(text()).toBe('Downloaded');
		await vi.advanceTimersByTimeAsync(9000);
		expect(text()).toBeUndefined();
	} finally {
		fakes.device.slowMs = 0;
		vi.useRealTimers();
	}
});

test('a second tap on Download, Share or Copy does not start it again, but another picture of the pin does', async () => {
	const pin = samplePin(1);
	const other = { ...pin.image, original: null, sizes: [{ url: 'https://i.pinimg.com/236x/aa/bb/cc/other.jpg', w: 236, h: 300 }] };
	const two = { ...pin, slides: [pin.image, other] };
	const count = () => fakes.device.calls.length;
	fakes.device.slowMs = 20;
	try {
		for (const run of [downloadPin, sharePin, copyPicture]) {
			fakes.device.calls.length = 0;
			// The page may know more about the picture by the second tap.
			const more = { ...pin, image: { ...pin.image, original: null } };
			expect(await Promise.all([run(pin), run(more), run(pin)])).toEqual([true, true, true]);
			expect(count()).toBe(1);
			await Promise.all([run(onlyPicture(two, 0)), run(onlyPicture(two, 1))]);
			expect(count()).toBe(3);
			await run(pin);
			expect(count()).toBe(4);
		}
	} finally {
		fakes.device.slowMs = 0;
	}
});

test.each([['sharing', sharePin, undefined], ['copying', copyPicture, 'Picture copied']] as const)('%s a picture says that it is loading when that takes a while', async (_, run, done) => {
	vi.useFakeTimers();
	const text = () => messages.current?.text;
	try {
		fakes.device.slowMs = 3000;
		const result = run(samplePin(1));
		await vi.advanceTimersByTimeAsync(400);
		expect(text()).toBeUndefined();
		await vi.advanceTimersByTimeAsync(200);
		expect(text()).toBe('Downloading');
		await vi.advanceTimersByTimeAsync(3000);
		expect(await result).toBe(true);
		expect(text()).toBe(done);
	} finally {
		fakes.device.slowMs = 0;
		vi.useRealTimers();
	}
});

test('all pictures of a pin chosen twice are saved once, and Try again still goes on', async () => {
	const pin = samplePin(1);
	const two = { ...pin, slides: [pin.image, pin.image] };
	fakes.device.slowMs = 20;
	try {
		expect(await Promise.all([downloadEach(two), downloadEach({ ...two })])).toEqual([true, true]);
		expect(fakes.device.calls).toHaveLength(2);
		fakes.device.failWith = 'TIMEOUT';
		expect(await downloadEach(two)).toBe(false);
		fakes.device.failWith = null;
		fakes.device.calls.length = 0;
		await messages.current?.action?.run();
		expect(fakes.device.calls).toHaveLength(2);
	} finally {
		fakes.device.slowMs = 0;
		fakes.device.failWith = null;
	}
});

test('several pictures that failed in the middle go on from there, and the message names the one that failed', async () => {
	const pin = samplePin(1);
	const three = { ...pin, slides: [pin.image, pin.image, pin.image] };
	const save = Device.saveMedia.bind(Device);
	let calls = 0;
	vi.spyOn(Device, 'saveMedia').mockImplementation((o) => (++calls === 3 ? Promise.reject(Object.assign(new Error(), { code: 'OFFLINE' })) : save(o)));
	await downloadEach(three);
	expect(messages.current).toMatchObject({ text: 'Downloaded 2 of 3. No connection.', sub: pin.title, action: { label: 'Try again' } });
	messages.current!.action!.run();
	await waitFor(() => expect(messages.current?.text).toBe('Downloaded all 3.'));
	expect(messages.current?.sub).toBe('In the folder Pictures/Pinfold');
	expect(calls).toBe(4);
});

test('an Undo does not come back after another picture was saved or downloaded', async () => {
	const [a, b] = [samplePin(1), samplePin(2)];
	for (const next of [() => savePin(b), () => downloadPin(b)]) {
		await library.save(a);
		await unsave([a]);
		await next();
		messages.dismiss();
		expect(messages.current).toBeNull();
	}
});

test('clearing the history takes its Undo away', async () => {
	const pin = samplePin(1);
	await settings.set({ history: 'keep' });
	await viewed.add(pin);
	const { undo, possible } = await viewed.remove(pin.id);
	offerUndo('forget', [pin], (p) => p.id, undo, { say: () => ({ text: 'Removed' }), still: possible });
	expect(messages.current?.text).toBe('Removed');
	await viewed.clear();
	toast('Cleared');
	await tick();
	messages.dismiss();
	expect(messages.current).toBeNull();
	await settings.set({ history: 'off' });
});

test('opening the list of a picture takes the message about adding it away; the others stay in it', async () => {
	const [a, b] = [samplePin(1), samplePin(2)];
	await library.createCollection('Kitchen');
	for (const pin of [a, b]) {
		const { view } = await picker(pin);
		await fireEvent.click(row(/^Kitchen/));
		await waitFor(() => expect(library.inCollections(pin.id)).toHaveLength(1));
		await tick();
		view.unmount();
	}
	expect(messages.current?.text).toBe('Added 2 pictures to Kitchen');
	(await picker(a)).view.unmount();
	expect(messages.current?.text).toBe('Added to Kitchen');
	messages.current!.action!.run();
	await waitFor(() => expect(library.isSaved(b.id)).toBe(false));
	expect(library.inCollections(a.id)).toHaveLength(1);
	(await picker(a)).view.unmount();
});

const picker = async (pin: Pin) => {
	const onclose = vi.fn();
	const view = render(CollectionPicker, { pin, onclose });
	await tick();
	return { onclose, view };
};
const row = (name: RegExp) => within(screen.getByRole('dialog')).getByRole('button', { name });

test('one tap adds a picture to a collection and saves it, and Undo takes both back', async () => {
	const pin = samplePin(1);
	await library.createCollection('Kitchen');
	const { onclose } = await picker(pin);
	expect(screen.queryByRole('button', { name: 'Unsave' })).toBeNull();
	await fireEvent.click(row(/^Kitchen/));
	await waitFor(() => expect(onclose).toHaveBeenCalled());
	expect(library.inCollections(pin.id).map((c) => c.name)).toEqual(['Kitchen']);
	expect(messages.current?.text).toBe('Added to Kitchen');
	messages.current!.action!.run();
	await waitFor(() => expect(library.isSaved(pin.id)).toBe(false));
	expect(library.collections[0].pinIds).toEqual([]);
});

test('Undo of adding keeps what was done since then', async () => {
	const pin = samplePin(1);
	const { view } = await picker(pin);
	await fireEvent.input(screen.getByRole('textbox', { name: 'Name of the collection' }), { target: { value: 'Kitchen' } });
	await fireEvent.click(row(/^Create and add/));
	await waitFor(() => expect(messages.current?.text).toBe('Added to Kitchen'));
	view.unmount();
	const kitchen = library.collections[0].id;
	await library.save(samplePin(2), kitchen);
	await library.createCollection('Balcony', [pin]);
	messages.current!.action!.run();
	await waitFor(() => expect(messages.current?.text).toBe('Put back'));
	expect(library.collections.find((c) => c.id === kitchen)?.pinIds).toEqual([samplePin(2).id]);
	expect(library.inCollections(pin.id).map((c) => c.name)).toEqual(['Balcony']);
});

test('a picture in a collection gets boxes to check, the one used last first, and the title follows', async () => {
	const pin = samplePin(1);
	await library.createCollection('Balcony');
	await library.createCollection('Kitchen', [pin]);
	const { onclose } = await picker(pin);
	const boxes = () => within(screen.getByRole('dialog')).getAllByRole('button', { name: /Balcony|Kitchen/ }).filter((b) => b.hasAttribute('aria-pressed'));
	expect(boxes().map((b) => [b.textContent?.includes('Kitchen'), b.getAttribute('aria-pressed')])).toEqual([[true, 'true'], [false, 'false']]);
	const title = () => screen.getByRole('dialog').getAttribute('aria-label') ?? screen.getByRole('heading').textContent;
	expect(title()).toBe('Saved in Kitchen');
	await fireEvent.click(boxes()[1]);
	await waitFor(() => expect(title()).toBe('Saved in 2 collections'));
	await fireEvent.click(boxes()[0]);
	await waitFor(() => expect(title()).toBe('Saved in Balcony'));
	await fireEvent.click(boxes()[1]);
	await waitFor(() => expect(title()).toBe('Saved, in no collection'));
	expect(library.isSaved(pin.id)).toBe(true);
	expect(onclose).not.toHaveBeenCalled();
	await fireEvent.click(row(/^Unsave/));
	await waitFor(() => expect(onclose).toHaveBeenCalled());
	expect(library.isSaved(pin.id)).toBe(false);
});

test('without collections the sheet asks for a name, and refuses an empty or repeated one', async () => {
	const pin = samplePin(1);
	await library.save(pin);
	const first = await picker(pin);
	expect(screen.getByRole('textbox', { name: 'Name of the collection' })).toBeTruthy();
	// Also here is a way to unsave.
	await fireEvent.click(row(/^Unsave/));
	await waitFor(() => expect(library.isSaved(pin.id)).toBe(false));
	first.view.unmount();

	await library.createCollection('Kitchen');
	const { onclose } = await picker(pin);
	await fireEvent.click(row(/^New collection/));
	const name = screen.getByRole('textbox', { name: 'Name of the collection' });
	const create = row(/^Create and add/);
	await fireEvent.click(create);
	expect(screen.getByRole('alert').textContent).toMatch(/Give the collection a name/);
	await fireEvent.input(name, { target: { value: ' kitchen ' } });
	await fireEvent.click(create);
	expect(screen.getByRole('alert').textContent).toMatch(/already/);
	await fireEvent.input(name, { target: { value: 'Balcony' } });
	await fireEvent.click(create);
	await waitFor(() => expect(onclose).toHaveBeenCalled());
	expect(library.collections.find((c) => c.name === 'Balcony')?.pinIds).toEqual([pin.id]);
});

test('a link is shown whole and without tracking before it opens', async () => {
	render(LinkSheet, { url: 'http://example.com/a?utm_source=x&id=1', onclose() {} });
	await tick();
	const dialog = screen.getByRole('dialog');
	expect(dialog.textContent).toContain('http://example.com/a?id=1');
	expect(dialog.textContent).toContain('no secure connection');
	expect(fakes.device.calls).toEqual([]);
	await fireEvent.click(screen.getByRole('button', { name: 'Open in browser' }));
	expect(fakes.device.calls).toEqual([{ method: 'openExternal', args: { url: 'http://example.com/a?id=1' } }]);
});

test('an unsafe address cannot be opened', async () => {
	render(LinkSheet, { url: 'https://localhost/_capacitor_http_interceptor_?u=x', onclose() {} });
	await tick();
	expect(screen.queryByRole('button', { name: 'Open in browser' })).toBeNull();
});

test('sharing: the picture, with a link if there is one, and the link alone if there is no picture; downloads report failures', async () => {
	const opaque = samplePin(1, { id: 'e1_abcdefghijkl', link: null });
	expect(pinterestLink(samplePin(1))).toBe('https://www.pinterest.com/pin/700000000001/');
	expect(pinterestLink({ ...opaque, link: 'https://example.com/a' })).toBeNull();
	await sharePin(opaque);
	expect(fakes.device.calls).toEqual([{ method: 'shareImage', args: { urls: expect.any(Array), text: undefined } }]);
	fakes.device.calls.length = 0;
	fakes.device.failWith = 'BLOCKED';
	expect(await sharePin(samplePin(1))).toBe(false);
	expect(fakes.device.calls.map((c) => c.method)).toEqual(['shareImage', 'shareText']);
	fakes.device.failWith = 'PERMISSION_DENIED';
	expect(await downloadPin(opaque)).toBe(false);
	await tick();
	expect(document.querySelector('.toast')?.textContent).toContain("isn't allowed to save files");
});
