import { expect, test, vi } from 'vitest';
import { followTopic, follows } from '../../src/lib/data/follows.svelte.ts';
import { loadData } from '../../src/lib/data/load.ts';
import { toggleFollow } from '../../src/lib/ui/follow.ts';
import type { ToastAction } from '../../src/lib/ui/toast.svelte.ts';

const said: { text: string; action?: ToastAction; still?: () => unknown }[] = [];
vi.mock('../../src/lib/ui/toast.svelte.ts', () => ({
	messages: { holds: (id: number) => said.length === id },
	toast: (text: string, action?: ToastAction, more = {}) => said.push({ text, action, ...more }),
	working: () => () => {}
}));

test('Undo brings back everything, also what was followed and unfollowed again meanwhile', async () => {
	await loadData();
	const [cats, boats, trains] = ['Cats', 'Boats', 'Trains'].map((name) => followTopic({ id: null, name }));
	for (const f of [trains, boats, cats]) await toggleFollow(f, false);
	const keys = () => follows.list.map((f) => f.key);
	const before = keys();
	expect(before).toHaveLength(3);
	const order = [...follows.list];
	const tap = async (f: typeof cats) => {
		await toggleFollow(f, false, order);
		said.at(-1)?.still?.();
	};
	for (const f of [cats, boats, boats, boats]) await tap(f);
	expect(keys()).toEqual([trains.key]);
	await said.at(-1)!.action!.run();
	expect(said.at(-1)!.text).toBe('Put back');
	expect(keys()).toEqual(before);
});
