import { readFileSync } from 'node:fs';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';
import { withoutNotes } from './scripts/texts.mjs';
import { fakeMedia } from './tests/harness/fake-media.ts';
import { kitPage } from './tests/ui/kit/plugin.ts';

/** The notes for translators stay out of the app. */
const languages: Plugin = {
	name: 'pinfold-languages',
	enforce: 'pre',
	load(id) {
		if (/\/src\/languages\/[\w-]+\.json$/.test(id)) return JSON.stringify(withoutNotes(JSON.parse(readFileSync(id, 'utf8'))));
	}
};

export default defineConfig(({ command }) => ({
	define: {
		// Release builds contain no fakes and no fixtures.
		__PINFOLD_FAKES__: JSON.stringify(command === 'serve' || process.env.PINFOLD_FAKES === '1')
	},
	// Keys have dots, so nothing could be imported by name.
	json: { namedExports: false },
	plugins: [languages, tailwindcss(), sveltekit(), fakeMedia(), process.env.PINFOLD_FAKES === '1' && kitPage()]
}));
