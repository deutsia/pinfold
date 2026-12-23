// @vitest-environment jsdom
import { flushSync } from 'svelte';
import { expect, test } from 'vitest';
import { follows, followTopic } from '../../src/lib/data/follows.svelte.ts';
import { hidden } from '../../src/lib/data/hidden.svelte.ts';
import { history } from '../../src/lib/data/history.svelte.ts';
import { library } from '../../src/lib/data/library.svelte.ts';
import { loadData } from '../../src/lib/data/load.ts';
import { settings } from '../../src/lib/data/settings.svelte.ts';
import { pin } from './helpers.ts';

test('screens follow every store', async () => {
	const seen: string[] = [];
	const stop = $effect.root(() => {
		$effect(() => {
			seen.push(
				[
					library.ready, library.isSaved('1001'), library.pins.length, library.collections.length,
					follows.list.length, hidden.allows(pin(1)), history.entries.length, settings.current.theme
				].join(' ')
			);
		});
	});
	flushSync();
	const steps = [
		loadData,
		() => library.createCollection('A', [pin(1)]),
		() => follows.toggle(followTopic({ id: null, name: 'cats' })),
		() => hidden.hidePerson(pin(1).author!),
		() => settings.set({ theme: 'black', history: 'session' }),
		() => history.add(pin(2))
	];
	for (const step of steps) {
		await step();
		flushSync();
	}
	stop();
	expect(seen).toEqual([
		'false false 0 0 0 true 0 system',
		'true false 0 0 0 true 0 system',
		'true true 1 1 0 true 0 system',
		'true true 1 1 1 true 0 system',
		'true true 1 1 1 false 0 system',
		'true true 1 1 1 false 0 black',
		'true true 1 1 1 false 1 black'
	]);
	expect(library.pins).toBe(library.pins);
});
