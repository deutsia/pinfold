import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

export const FIXTURES = join(import.meta.dirname, 'fixtures');

export interface FakePicture { status: number; type: string; body: string }

let sizes: Map<string, { w: number; h: number }> | null = null;

function collect(node: unknown, into: Map<string, { w: number; h: number }>) {
	if (typeof node !== 'object' || node === null) return;
	const { url, width, height } = node as Record<string, unknown>;
	if (typeof url === 'string' && typeof width === 'number' && typeof height === 'number') {
		into.set(url, { w: width, h: height });
	}
	for (const value of Object.values(node)) collect(value, into);
}

function fixtureSizes() {
	if (!sizes) {
		sizes = new Map();
		for (const f of readdirSync(FIXTURES)) {
			if (f.endsWith('.json')) collect(JSON.parse(readFileSync(join(FIXTURES, f), 'utf8')), sizes);
		}
	}
	return sizes;
}

function sizeOf(url: string): { w: number; h: number } {
	const known = fixtureSizes().get(url);
	if (known) return known;
	const w = Number(/\/(\d{2,4})x(?:\d+(?:_RS)?)?\//.exec(url)?.[1] ?? 736);
	return /_RS\//.test(url) ? { w, h: w } : { w, h: Math.round(w * 1.4) };
}

/**
 * Stands in for MediaInterceptor. A drawn picture for any /_pf/<pinimg host>/ address, in the size the fixtures give.
 * An address containing /404/ or /403/ answers with that status, any other host with 403.
 */
export function fakePicture(path: string): FakePicture {
	const m = /^\/_pf\/([is]\.pinimg\.com)(\/[^?#]+)$/.exec(path);
	if (!m) return { status: 403, type: 'text/plain', body: '' };
	const forced = /\/(403|404)\//.exec(m[2]);
	if (forced) return { status: Number(forced[1]), type: 'text/plain', body: '' };
	const { w, h } = sizeOf(`https://${m[1]}${m[2]}`);
	const name = m[2].slice(m[2].lastIndexOf('/') + 1);
	let hue = 0;
	for (const c of name) hue = (hue * 31 + c.charCodeAt(0)) % 360;
	const body =
		`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
		`<rect width="100%" height="100%" fill="hsl(${hue} 35% 55%)"/>` +
		`<circle cx="${w / 2}" cy="${h * 0.4}" r="${w * 0.28}" fill="hsl(${(hue + 40) % 360} 45% 72%)"/>` +
		`<path d="M0 ${h}L${w * 0.35} ${h * 0.6}L${w * 0.6} ${h * 0.8}L${w} ${h * 0.5}V${h}Z" fill="hsl(${hue} 40% 32%)"/></svg>`;
	return { status: 200, type: 'image/svg+xml', body };
}

/** Serves the drawn pictures in `vite dev`. */
export function fakeMedia(): Plugin {
	return {
		name: 'pinfold-fake-media',
		apply: 'serve',
		configureServer(server) {
			server.middlewares.use((req, res, next) => {
				const path = req.url ?? '';
				if (!path.startsWith('/_pf/')) return next();
				const p = fakePicture(path);
				res.writeHead(p.status, { 'Content-Type': p.type, 'Cache-Control': 'no-store' }).end(p.body);
			});
		}
	};
}
