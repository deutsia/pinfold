// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, expect, test, vi } from 'vitest';
import { goto } from '$app/navigation';
import { fakes } from '../../src/lib/native/fake/index.ts';
import LinkScreen from '../../src/routes/link/LinkScreen.svelte';

vi.mock('$app/navigation', () => ({ goto: vi.fn(async () => {}), afterNavigate() {}, beforeNavigate() {} }));

beforeEach(() => {
	fakes.reset();
	vi.mocked(goto).mockClear();
});
const open = (url = 'https://pin.it/abc123') => render(LinkScreen, { url });
const page = () => document.body.textContent;

test('a short link is asked about once and its screen gives way to what it leads to', async () => {
	open();
	expect(page()).toContain('pin.it/abc123');
	await waitFor(() => expect(goto).toHaveBeenCalledWith('/pin/23292123068924021', { replaceState: true }));
	expect(fakes.router.requests).toEqual([{ kind: 'short-link', url: 'https://pin.it/abc123' }]);
});

test.each([
	['leads elsewhere', () => (fakes.router.reply = { status: 302, location: 'https://api.example.org/x' }), "Pinfold can't open where this link leads."],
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
