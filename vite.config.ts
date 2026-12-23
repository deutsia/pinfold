import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { fakeMedia } from './tests/harness/fake-media.ts';
import { kitPage } from './tests/ui/kit/plugin.ts';

export default defineConfig(({ command }) => ({
	define: {
		// Release builds contain no fakes and no fixtures.
		__PINFOLD_FAKES__: JSON.stringify(command === 'serve' || process.env.PINFOLD_FAKES === '1')
	},
	plugins: [tailwindcss(), sveltekit(), fakeMedia(), process.env.PINFOLD_FAKES === '1' && kitPage()]
}));
