// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { goto } from '$app/navigation';
import { handle, incoming, receive } from '../../src/lib/app/incoming.svelte.ts';
import { searches } from '../../src/lib/data/searches.svelte.ts';
import { startSearch } from '../../src/lib/feed/search.ts';
import { messages } from '../../src/lib/ui/toast.svelte.ts';
import { fakes } from '../../src/lib/native/fake/index.ts';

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
	['https://www.pinterest.com/search/pins/?q=red%20tea', '/search/results?q=red%20tea&type=pins'],
	['https://www.pinterest.com/search/users/?q=red%20tea', '/search/results?q=red%20tea&type=people']
])('%s leads to %s', (value, path) => expect(text(value)).toMatchObject({ kind: 'open', path }));

test('other text becomes a search, other links nothing', () => {
	expect(text('  small   garden\npaths ')).toEqual({ kind: 'words', words: 'small garden paths', path: '/search/results?q=small%20garden%20paths&type=pins' });
	expect((text('x'.repeat(900)) as { words: string }).words).toHaveLength(100);
	expect(text('https://example.org/a').kind).toBe('unknown');
	expect(text('https://www.pinterest.com/pin/e1_abcdefghijklmnop/').kind).toBe('unknown');
	expect(text('   ').kind).toBe('unknown');
});

test('a damaged link to a shared collection is not offered as a search, because the key may be in it', () => {
	const key = 'dIoVFYPRRoZ2P_-l_v-Juw';
	expect(text(`pinfold.deutsia.com/#${key}`)).toMatchObject({ kind: 'open', path: expect.stringMatching(/^\/import\?link=/) });
	for (const damaged of [`pinfold.deutsia.com/#${key}_`, `${'x '.repeat(80)}pinfold.deutsia.com/#${key}_`]) expect(text(damaged).kind).toBe('unknown');
});

test('the address of the website goes on to the browser, a damaged link to a collection does not', async () => {
	for (const value of ['https://pinfold.deutsia.com/', 'https://pinfold.deutsia.com', 'https://pinfold.deutsia.com/?utm_source=x#']) {
		fakes.device.calls.length = 0;
		receive({ kind: 'link', value });
		await vi.waitFor(() => expect(fakes.device.calls).toEqual([{ method: 'openExternal', args: { url: 'https://pinfold.deutsia.com/' } }]));
	}
	expect(link('https://pinfold.deutsia.com/#abc').kind).toBe('unknown');
	expect(link('https://pinfold.deutsia.com.evil.example/').kind).toBe('unknown');
});

test('reading a link never makes a request', () => {
	expect(text('https://pin.it/abc123')).toEqual({ kind: 'short', url: 'https://pin.it/abc123' });
	expect(fakes.router.requests).toEqual([]);
});

test('a link opens at once, a short one on the screen that asks about it, and only words are asked about', async () => {
	const go = vi.mocked(goto);
	receive({ kind: 'text', value: 'https://www.pinterest.com/someone/' });
	await vi.waitFor(() => expect(go).toHaveBeenLastCalledWith('/person/someone'));
	receive({ kind: 'text', value: 'https://pin.it/abc123' });
	await vi.waitFor(() => expect(go).toHaveBeenLastCalledWith('/link?to=https%3A%2F%2Fpin.it%2Fabc123'));
	expect(incoming.asked).toBe(null);
	go.mockClear();
	receive({ kind: 'text', value: 'small garden' });
	expect(incoming.asked?.words).toBe('small garden');
	incoming.close();
	expect(go).not.toHaveBeenCalled();
});

test('the key of a shared collection is never searched for', async () => {
	const key = 'dIoVFYPRRoZ2P_-l_v-Juw';
	const add = vi.spyOn(searches, 'add');
	for (const link of [`pinfold.deutsia.com/#${key}`, `http://pinfold.deutsia.com/#${key}`, `www.pinfold.deutsia.com/#${key}`]) {
		await startSearch(link);
		expect(goto).toHaveBeenLastCalledWith(`/import?link=${encodeURIComponent(`https://pinfold.deutsia.com/#${key}`)}`);
	}
	vi.mocked(goto).mockClear();
	for (const damaged of [`pinfold.deutsia.com/#${key}_`, `Look: pinfold.deutsia.com/#${key.slice(1)}`]) {
		expect(await startSearch(damaged)).toBe(false);
		expect(messages.current?.text).toBe("Pinfold can't open this link.");
	}
	expect(goto).not.toHaveBeenCalled();
	expect(add).not.toHaveBeenCalled();
	await startSearch('vases');
	expect(goto).toHaveBeenCalledWith('/search/results?q=vases&type=pins');
});
