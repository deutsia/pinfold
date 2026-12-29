// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, expect, test, vi } from 'vitest';
import { goto } from '$app/navigation';
import { fakes } from '../../src/lib/native/fake/index.ts';
import { Router } from '../../src/lib/native/index.ts';
import LinkScreen from '../../src/routes/link/LinkScreen.svelte';
import TurnOff from '../../src/routes/settings/instance/TurnOff.svelte';

vi.mock('$app/navigation', () => ({ goto: vi.fn(async () => {}), afterNavigate() {}, beforeNavigate() {} }));

Element.prototype.animate = function () {
	const a = { cancel() {}, onfinish: null as null | (() => void), currentTime: 0, startTime: 0, playState: 'finished' };
	queueMicrotask(() => a.onfinish?.());
	return a as unknown as Animation;
};

beforeEach(() => {
	fakes.reset();
	vi.mocked(goto).mockClear();
});
const open = (url = 'https://pin.it/abc123') => render(LinkScreen, { url });
const page = () => document.body.textContent;
/** pin.it, then the one address it sends every link to. What that leads to is not loaded. */
const BOTH = ['https://pin.it/abc123', 'https://api.pinterest.com/url_shortener/abc123/redirect/'].map((url) => ({ kind: 'short-link', url }));

test('a short link is asked about once and its screen gives way to what it leads to', async () => {
	open();
	expect(page()).toContain('pin.it/abc123');
	await waitFor(() => expect(goto).toHaveBeenCalledWith('/pin/23292123068924021', { replaceState: true }));
	expect(fakes.router.requests).toEqual(BOTH);
});

test.each([
	['leads elsewhere', () => (fakes.router.reply = { status: 302, location: 'https://api.example.org/x' }), "Pinfold can't open where this link leads."],
	['leads to the shortener for another link', () => (fakes.router.reply = { status: 308, location: 'https://api.pinterest.com/url_shortener/other/redirect/' }), "Pinfold can't open where this link leads."],
	['leads elsewhere on the same host', () => (fakes.router.reply = { status: 308, location: 'https://api.pinterest.com/v3/users/me/' }), "Pinfold can't open where this link leads."],
	['goes round in circles', () => (fakes.router.reply = { status: 308, location: 'https://api.pinterest.com/url_shortener/abc123/redirect/' }), "Pinfold can't open where this link leads."],
	['leads to another short one', () => (fakes.router.reply = { status: 302, location: 'https://pin.it/again' }), "Pinfold can't open where this link leads."],
	['is refused', () => (fakes.router.reply = { status: 429 }), "Pinterest isn't answering right now."],
	['fails', () => (fakes.router.failWith = 'ROUTE_DOWN'), "Pinterest can't be reached right now."],
	['is asked beside an instance', () => (fakes.router.failWith = 'NOT_ON_ROUTE'), "Short links don't work with an instance."]
])('a short link that %s says so and opens nothing', async (_, prepare, words) => {
	prepare();
	open();
	await waitFor(() => expect(page()).toContain(words));
	expect(goto).not.toHaveBeenCalled();
});

test('a link that failed is named and can be tried again', async () => {
	fakes.router.failWith = 'ROUTE_DOWN';
	open();
	await waitFor(() => expect(page()).toContain("pin.it/abc123 couldn't be opened."));
	fakes.router.failWith = null;
	await fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
	await waitFor(() => expect(goto).toHaveBeenCalledOnce());
});

test('anything but a short link is not asked about', () => {
	open('https://evil.example/pin/1');
	expect(page()).toContain("Pinfold can't open this link.");
	expect(fakes.router.requests).toEqual([]);
});

test('with an instance on, a short link is only asked about after a yes, and not when the instance could not be turned off', async () => {
	await Router.setRoute({ config: { mode: 'instance', base: 'https://pics.example.org' } });
	render(TurnOff);
	open();
	const button = await screen.findByRole('button', { name: 'Turn off the instance' });
	const setRoute = vi.spyOn(Router, 'setRoute').mockRejectedValueOnce(new Error('IO'));
	await fireEvent.click(button);
	await fireEvent.click(await screen.findByRole('button', { name: 'Turn off' }));
	await waitFor(() => expect(setRoute).toHaveBeenCalledOnce());
	await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
	expect(fakes.router.requests).toEqual([]);
	expect(page()).toContain("Short links don't work with an instance.");

	await fireEvent.click(button);
	await fireEvent.click(await screen.findByRole('button', { name: 'Turn off' }));
	await waitFor(() => expect(goto).toHaveBeenCalledWith('/pin/23292123068924021', { replaceState: true }));
	expect(setRoute).toHaveBeenLastCalledWith({ config: { mode: 'direct' }, confirmed: true });
	expect(fakes.router.requests).toEqual(BOTH);
});
