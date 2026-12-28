import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import type { FakeControl, FakeSeed } from '../../src/lib/native/fake/control.ts';
import { fakePicture } from './fake-media.ts';

declare global {
	interface Window {
		__pinfold: FakeControl;
		__pinfoldSeed?: FakeSeed;
	}
}

const ROOT = join(import.meta.dirname, '../../build-fakes');
const TYPES: Record<string, string> = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript',
	'.css': 'text/css',
	'.json': 'application/json',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.woff2': 'font/woff2',
	'.txt': 'text/plain'
};

/** Behaves like Capacitor's local server: files, then index.html for any path without a dot. */
function serve(): Promise<Server> {
	if (!existsSync(join(ROOT, 'index.html'))) throw new Error('build-fakes/ is missing. Run: npm run build:fakes');
	const server = createServer((req, res) => {
		const path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
		if (path.startsWith('/_pf/')) {
			const p = fakePicture(path);
			res.writeHead(p.status, { 'Content-Type': p.type, 'Cache-Control': 'no-store' }).end(p.body);
			return;
		}
		const file = join(ROOT, normalize(path));
		if (path !== '/' && file.startsWith(ROOT) && existsSync(file) && statSync(file).isFile()) {
			res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
		} else if (extname(path) === '') {
			res.writeHead(200, { 'Content-Type': TYPES['.html'] }).end(readFileSync(join(ROOT, 'index.html')));
		} else {
			res.writeHead(404).end();
		}
	});
	return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server)));
}

function findChromium(): string {
	const cache = join(homedir(), '.cache/ms-playwright');
	const shells = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')) : [];
	const candidates = [
		process.env.PINFOLD_CHROME ?? '',
		...shells.flatMap((d) => [
			join(cache, d, 'chrome-headless-shell-linux64/chrome-headless-shell'),
			join(cache, d, 'chrome-linux/headless_shell')
		]),
		'/usr/bin/google-chrome',
		'/usr/bin/chromium-browser',
		'/usr/bin/chromium'
	];
	const found = candidates.find((c) => c !== '' && existsSync(c));
	if (!found) throw new Error('No Chromium found. Set PINFOLD_CHROME.');
	return found;
}

export interface OpenOptions {
	seed?: FakeSeed;
	width?: number;
	height?: number;
	/** 2 = 200% text */
	textScale?: number;
	colorScheme?: 'light' | 'dark';
	/** The phone's language. en-XA and ar-XB are the test languages. */
	locale?: string;
}
export interface OpenApp {
	page: Page;
	context: BrowserContext;
	/** Policy violations, uncaught errors and requests that tried to leave the app. A healthy screen has none. */
	problems: string[];
	close(): Promise<void>;
}
export interface Harness {
	origin: string;
	open(path: string, options?: OpenOptions): Promise<OpenApp>;
	close(): Promise<void>;
}

/** One browser and one server for a test file. Run it under `flock /tmp/pinfold-chrome.lock`. */
export async function startHarness(): Promise<Harness> {
	const server = await serve();
	let browser: Browser;
	try {
		browser = await chromium.launch({ executablePath: findChromium(), headless: true });
	} catch (e) {
		server.close();
		throw e;
	}
	const origin = `http://localhost:${(server.address() as AddressInfo).port}`;

	return {
		origin,
		async open(path, { seed, width = 360, height = 780, textScale = 1, colorScheme = 'light', locale = 'en-US' } = {}) {
			const context = await browser.newContext({
				viewport: { width, height },
				deviceScaleFactor: 2,
				hasTouch: true,
				isMobile: true,
				colorScheme,
				locale
			});
			const problems: string[] = [];
			await context.exposeFunction('__reportProblem', (text: string) => void problems.push(text));
			await context.addInitScript(
				({ seed, textScale }) => {
					// What WebView 111, the oldest one allowed, does not have. The browser here is much newer.
					const later: [object, string[]][] = [
						[URL, ['canParse', 'parse']], [Object, ['groupBy']], [Map, ['groupBy']],
						[Promise, ['withResolvers', 'try']], [Array, ['fromAsync']],
						[Set.prototype, ['union', 'intersection', 'difference', 'symmetricDifference', 'isSubsetOf', 'isSupersetOf', 'isDisjointFrom']],
						[Object.getPrototypeOf(Object.getPrototypeOf([].values())), ['map', 'filter', 'some', 'every', 'find', 'take', 'drop', 'reduce', 'flatMap', 'forEach', 'toArray']]
					];
					for (const [owner, names] of later) for (const n of names) delete (owner as Record<string, unknown>)[n];
					window.__pinfoldSeed = seed;
					const report = (window as unknown as { __reportProblem(t: string): void }).__reportProblem;
					addEventListener('securitypolicyviolation', (e) =>
						report(`csp ${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`)
					);
					if (textScale !== 1) {
						addEventListener('DOMContentLoaded', () => {
							document.documentElement.style.fontSize = `${textScale * 100}%`;
						});
					}
				},
				{ seed, textScale }
			);
			await context.route(
				(url) => url.origin !== origin && url.protocol !== 'data:' && url.protocol !== 'blob:',
				(route) => {
					problems.push(`left the app: ${route.request().url()}`);
					return route.abort();
				}
			);
			const page = await context.newPage();
			page.on('pageerror', (e) => problems.push(`error ${e.message}`));
			page.on('console', (m) => {
				if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`console ${m.text()}`);
			});
			await page.goto(origin + path, { waitUntil: 'load' });
			// The app starts after the load event.
			await page.waitForFunction(() => '__pinfold' in window, undefined, { timeout: 15_000 });
			return { page, context, problems, close: () => context.close() };
		},
		async close() {
			await browser.close();
			await new Promise((done) => server.close(done));
		}
	};
}

/** The new screen is there a moment after its address, once the move to it has ended. */
export const settled = (page: Page) => page.waitForFunction(() => !document.documentElement.matches(':active-view-transition'));

/** What Android sends for the back button and the back gesture. */
export const nativeBack = (page: Page) =>
	page.evaluate(() => {
		const { App } = (window as unknown as { Capacitor: { Plugins: Record<string, { notifyListeners(e: string, d: object): void }> } }).Capacitor.Plugins;
		App.notifyListeners('backButton', { canGoBack: true });
	});
