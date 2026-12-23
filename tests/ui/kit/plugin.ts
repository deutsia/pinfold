import type { Plugin } from 'vite';

/** Adds the kit page to the build for browser tests, as a file that no screen of the app refers to. */
export function kitPage(): Plugin {
	let inBrowser = false;
	return {
		name: 'pinfold-kit-page',
		apply: 'build',
		configResolved(config) {
			inBrowser = !config.build.ssr;
		},
		buildStart() {
			if (inBrowser) this.emitFile({ type: 'chunk', id: 'tests/ui/kit/open.ts', fileName: '_app/kit.js', preserveSignature: 'strict' });
		}
	};
}
