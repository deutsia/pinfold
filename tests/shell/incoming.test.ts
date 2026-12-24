// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { goto } from '$app/navigation';
import { handle, incoming, receive } from '../../src/lib/app/incoming.svelte.ts';
import { fakes } from '../../src/lib/native/fake/index.ts';
import { messages } from '../../src/lib/ui/index.ts';

vi.mock('$app/navigation', () => ({ goto: vi.fn(async () => {}), afterNavigate() {}, beforeNavigate() {} }));

// jsdom has no animations.
Element.prototype.animate ??= () => ({ cancel() {} }) as unknown as Animation;
beforeEach(() => fakes.reset());

const link = (value: string) => handle({ kind: 'link', value });
const text = (value: string) => handle({ kind: 'text', value });

test('what is to be imported goes to the import screen, which asks', () => {
	expect(link('pinfold://import/aB3x')).toEqual({ kind: 'open', path: '/import?code=aB3x' });
	expect(link('PINFOLD://IMPORT/aB3x')).toEqual({ kind: 'open', path: '/import?code=aB3x' });
	expect(text('see https://paste.rs/aB3x')).toEqual({ kind: 'open', path: '/import?code=aB3x' });
	const share = JSON.stringify({ n: 'A & B', p: ['1'] });
	const h = text(share);
	expect(h.kind).toBe('open');
	expect(new URL((h as { path: string }).path, 'http://x').searchParams.get('share')).toBe(share);
});

test.each([
	['pinfold://'], ['pinfold://settings'], ['pinfold://import/'], ['pinfold://import/../x'], ['pinfold://import/a%2Fb'], ['pinfold://import/a?b://']
])("%s opens nothing that wasn't asked for", (value) => {
	const h = link(value);
	expect(['unknown', 'open']).toContain(h.kind);
	if (h.kind === 'open') expect(h.path).toMatch(/^\/import\?code=[A-Za-z0-9.]+$/);
});

test.each([
	['Look https://www.pinterest.com/pin/123456/?utm=x', '/pin/123456'],
	['https://de.pinterest.com/someone/my-board/', '/board/someone/my-board'],
	['https://www.pinterest.com/someone/', '/person/someone'],
	['https://www.pinterest.com/search/pins/?q=red%20tea', '/search/results?q=red%20tea&type=pins']
])('%s leads to %s', (value, path) => expect(text(value)).toMatchObject({ kind: 'open', path }));

test('other text becomes a search, other links nothing', () => {
	expect(text('  small   garden\npaths ')).toEqual({ kind: 'words', words: 'small garden paths', path: '/search/results?q=small%20garden%20paths&type=pins' });
	expect((text('x'.repeat(900)) as { words: string }).words).toHaveLength(100);
	expect(text('https://example.org/a').kind).toBe('unknown');
	expect(text('https://www.pinterest.com/pin/e1_abcdefghijklmnop/').kind).toBe('unknown');
	expect(text('   ').kind).toBe('unknown');
});

test('reading a link never makes a request', () => {
	expect(text('https://pin.it/abc123')).toEqual({ kind: 'short', url: 'https://pin.it/abc123' });
	expect(fakes.router.requests).toEqual([]);
});

test('a link opens at once, a short one after one request, and only words are asked about', async () => {
	const go = vi.mocked(goto);
	receive({ kind: 'text', value: 'https://www.pinterest.com/someone/' });
	await vi.waitFor(() => expect(go).toHaveBeenLastCalledWith('/person/someone'));
	receive({ kind: 'text', value: 'https://pin.it/abc123' });
	await vi.waitFor(() => expect(go).toHaveBeenLastCalledWith('/pin/23292123068924021'));
	expect(fakes.router.requests).toEqual([{ kind: 'short-link', url: 'https://pin.it/abc123' }]);
	expect(incoming.asked).toBe(null);
	go.mockClear();
	receive({ kind: 'text', value: 'small garden' });
	expect(incoming.asked?.words).toBe('small garden');
	incoming.close();
	expect(go).not.toHaveBeenCalled();
});

test.each([
	['leads elsewhere', () => (fakes.router.reply = { status: 302, location: 'https://api.example.org/x' }), "Pinfold can't open where this link leads."],
	['leads to another short one', () => (fakes.router.reply = { status: 302, location: 'https://pin.it/again' }), "Pinfold can't open where this link leads."],
	['is refused', () => (fakes.router.reply = { status: 429 }), "Pinterest isn't answering right now."],
	['fails', () => (fakes.router.failWith = 'ROUTE_DOWN'), "Pinterest can't be reached right now."],
	['is asked beside an instance', () => (fakes.router.failWith = 'NOT_ON_ROUTE'), "Short links don't work with an instance."]
])('a short link that %s says so and opens nothing', async (_, prepare, words) => {
	vi.mocked(goto).mockClear();
	prepare();
	receive({ kind: 'text', value: 'https://pin.it/abc123' });
	await vi.waitFor(() => expect(messages.current?.text).toBe(words));
	expect(goto).not.toHaveBeenCalled();
});
