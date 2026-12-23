import { defineConfig } from 'vitest/config';

// Needs build-fakes/ (npm run build:fakes) and a Chromium, see tests/harness/browser.ts.
export default defineConfig({
	test: {
		include: ['tests/**/*.browser.test.ts'],
		environment: 'node',
		fileParallelism: false,
		maxWorkers: 1,
		testTimeout: 60_000,
		hookTimeout: 60_000
	}
});
