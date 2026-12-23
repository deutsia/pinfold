import { afterAll, beforeAll, expect, test } from 'vitest';
import { startHarness, type Harness } from './browser.ts';

const ROUTES = [
	'/',
	'/search',
	'/search/results?q=cottage&type=pins',
	'/pin/23292123068924021',
	'/board/example_user/example-board',
	'/person/example_user',
	'/library',
	'/library/abc',
	'/library/recent',
	'/import',
	'/settings',
	'/settings/privacy',
	'/settings/hidden',
	'/settings/following',
	'/settings/about',
	'/welcome'
];

let app: Harness;
beforeAll(async () => {
	app = await startHarness();
});
afterAll(() => app?.close());

test.each(ROUTES)('%s renders without a policy error', async (path) => {
	const { page, problems, close } = await app.open(path);
	await page.locator('h1').first().waitFor({ timeout: 10_000 });
	expect(await page.locator('main').count()).toBe(1);
	expect(await page.title()).not.toMatch(/404|error/i);
	expect(problems).toEqual([]);
	await close();
});

test('the policy is active and the harness sees violations', async () => {
	const { page, problems, close } = await app.open('/');
	const policy = await page.locator('meta[http-equiv="content-security-policy"]').getAttribute('content');
	expect(policy).toContain("default-src 'none'");
	expect(policy).toMatch(/script-src 'self' 'sha256-/);
	expect(policy).not.toMatch(/style-src[^;]*sha256/);
	await page.evaluate(() => {
		const s = document.createElement('script');
		s.textContent = 'window.__ran = true';
		document.head.append(s);
		new Image().src = 'https://evil.example/a.jpg';
	});
	await expect.poll(() => problems.join('\n')).toMatch(/csp script-src[\s\S]*csp img-src/);
	expect(await page.evaluate(() => '__ran' in window)).toBe(false);
	await close();
});

test('fakes can be steered from a browser test, and drawn pictures load or fail on demand', async () => {
	const { page, close } = await app.open('/', { seed: { route: { config: { mode: 'tor', port: 9050 } } } });
	const result = await page.evaluate(async () => {
		window.__pinfold.router.failWith = 'ROUTE_DOWN';
		const load = (src: string) =>
			new Promise<string>((done) => {
				const i = new Image();
				i.onload = () => done(`${i.naturalWidth}x${i.naturalHeight}`);
				i.onerror = () => done('error');
				i.src = src;
			});
		return {
			code: window.__pinfold.router.failWith,
			good: await load('/_pf/i.pinimg.com/236x/ab/cd/ef/abcdef.jpg'),
			missing: await load('/_pf/i.pinimg.com/404/ab/cd/ef/abcdef.jpg'),
			foreign: await load('/_pf/evil.example/a.jpg')
		};
	});
	expect(result).toEqual({ code: 'ROUTE_DOWN', good: '236x330', missing: 'error', foreign: 'error' });
	await close();
});
