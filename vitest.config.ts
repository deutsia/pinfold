import { sveltekit } from '@sveltejs/kit/vite';
import { svelteTesting } from '@testing-library/svelte/vite';
import { defineConfig } from 'vitest/config';

// Component tests start with: // @vitest-environment jsdom
export default defineConfig({
	define: { __PINFOLD_FAKES__: 'true' },
	plugins: [sveltekit(), svelteTesting()],
	test: {
		include: ['tests/**/*.test.ts'],
		exclude: ['tests/**/*.browser.test.ts'],
		environment: 'node',
		maxWorkers: 2
	}
});
