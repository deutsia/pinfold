// @vitest-environment jsdom
import { beforeEach, expect, test } from 'vitest';
import { handle, lookUp } from '../../src/lib/app/incoming.svelte.ts';
import { fakes } from '../../src/lib/native/fake/index.ts';

beforeEach(() => fakes.reset());

const link = (value: string) => handle({ kind: 'link', value });
const text = (value: string) => handle({ kind: 'text', value });

test('import links go to the import screen, which asks', () => {
	expect(link('pinfold://import/aB3x')).toEqual({ kind: 'import', path: '/import?code=aB3x' });
	expect(link('PINFOLD://IMPORT/aB3x')).toEqual({ kind: 'import', path: '/import?code=aB3x' });
	expect(text('see https://paste.rs/aB3x')).toEqual({ kind: 'import', path: '/import?code=aB3x' });
	const share = JSON.stringify({ n: 'A & B', p: ['1'] });
	const h = text(share);
	expect(h.kind).toBe('import');
	expect(new URL((h as { path: string }).path, 'http://x').searchParams.get('share')).toBe(share);
});

test.each([
	['pinfold://'], ['pinfold://settings'], ['pinfold://import/'], ['pinfold://import/../x'], ['pinfold://import/a%2Fb'], ['pinfold://import/a?b://']
])('%s opens nothing that was not asked for', (value) => {
	const h = link(value);
	expect(['unknown', 'import']).toContain(h.kind);
	if (h.kind === 'import') expect(h.path).toMatch(/^\/import\?code=[A-Za-z0-9.]+$/);
});

test.each([
	['Look https://www.pinterest.com/pin/123456/?utm=x', '/pin/123456'],
	['https://de.pinterest.com/someone/my-board/', '/board/someone/my-board'],
	['https://www.pinterest.com/someone/', '/person/someone'],
	['https://www.pinterest.com/search/pins/?q=red%20tea', '/search/results?q=red%20tea&type=pins']
])('%s is shown first, then leads to %s', (value, path) => expect(text(value)).toMatchObject({ kind: 'target', path }));

test('other text becomes a search, other links nothing', () => {
	expect(text('  small   garden\npaths ')).toEqual({ kind: 'words', words: 'small garden paths', path: '/search/results?q=small%20garden%20paths&type=pins' });
	expect((text('x'.repeat(900)) as { words: string }).words).toHaveLength(100);
	expect(text('https://example.org/a').kind).toBe('unknown');
	expect(text('https://www.pinterest.com/pin/e1_abcdefghijklmnop/').kind).toBe('unknown');
	expect(text('   ').kind).toBe('unknown');
});

test('reading a link never makes a request; a short link makes exactly one, when asked', async () => {
	const h = text('https://pin.it/abc123');
	expect(h).toEqual({ kind: 'short', url: 'https://pin.it/abc123' });
	expect(fakes.router.requests).toEqual([]);
	const signal = new AbortController().signal;
	expect(await lookUp('https://pin.it/abc123', signal)).toMatchObject({ kind: 'target', path: '/pin/23292123068924021' });
	expect(fakes.router.requests).toEqual([{ kind: 'short-link', url: 'https://pin.it/abc123' }]);
});

test('a short link that leads elsewhere, fails or is stopped', async () => {
	const go = (signal = new AbortController().signal) => lookUp('https://pin.it/abc123', signal);
	fakes.router.reply = { status: 302, location: 'https://api.example.org/x' };
	expect(await go()).toBeNull();
	fakes.router.reply = { status: 302, location: 'https://pin.it/again' };
	expect(await go()).toBeNull();
	fakes.router.reply = { status: 200, location: null };
	expect(await go()).toBeNull();
	fakes.router.reply = { status: 404 };
	await expect(go()).rejects.toMatchObject({ kind: 'not-found' });
	fakes.router.reply = { status: 429 };
	await expect(go()).rejects.toMatchObject({ kind: 'refused' });
	fakes.router.reply = null;
	fakes.router.failWith = 'ROUTE_DOWN';
	await expect(go()).rejects.toMatchObject({ kind: 'route-down' });
	fakes.router.failWith = null;
	fakes.router.delayMs = 50;
	const job = new AbortController();
	const running = go(job.signal);
	job.abort();
	await expect(running).rejects.toMatchObject({ kind: 'cancelled' });
});
