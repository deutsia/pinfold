import { sveltekit } from '@sveltejs/kit/vite';
import { realpathSync } from 'node:fs';
import { svelteTesting } from '@testing-library/svelte/vite';
import { defineConfig } from 'vitest/config';

// Component tests start with: // @vitest-environment jsdom
export default defineConfig({
	define: { __PINFOLD_FAKES__: 'true' },
	plugins: [sveltekit(), svelteTesting()],
	// In a git worktree node_modules may be a link to the main checkout.
	server: { fs: { allow: ['.', realpathSync('node_modules')] } },
	test: {
		include: ['tests/**/*.test.ts'],
		exclude: ['tests/**/*.browser.test.ts'],
		environment: 'node',
		maxWorkers: 2
	}
});
