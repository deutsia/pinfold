import { readFileSync } from 'node:fs';
import adapter from '@sveltejs/adapter-static';

const out = process.env.PINFOLD_FAKES === '1' ? 'build-fakes' : 'build';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	kit: {
		// Default is a build timestamp, which makes every build different.
		version: { name: JSON.parse(readFileSync('./package.json', 'utf8')).version },
		csp: {
			mode: 'hash',
			directives: {
				'default-src': ['none'],
				'script-src': ['self'],
				'style-src': ['self', 'unsafe-inline'],
				'img-src': ['self', 'data:', 'blob:'],
				'font-src': ['self'],
				'connect-src': ['self'],
				'base-uri': ['none'],
				'form-action': ['none'],
				'frame-src': ['none'],
				'object-src': ['none'],
				'worker-src': ['none']
			}
		},
		adapter: adapter({
			pages: out,
			assets: out,
			fallback: 'index.html',
			precompress: false,
			strict: false
		})
	}
};

export default config;
