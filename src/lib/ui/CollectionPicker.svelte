<script lang="ts">
	import type { Pin } from '../api/types.ts';
	import { library } from '../data/library.svelte.ts';
	import type { Collection, SaveResult } from '../data/model.ts';
	import Button from './Button.svelte';
	import Field from './Field.svelte';
	import { notSaved, removePin } from './pin-actions.ts';
	import Row from './Row.svelte';
	import Sheet from './Sheet.svelte';
	import { toast } from './toast.svelte.ts';

	/** Open while there is a pin. */
	let { pin, onclose }: { pin: Pin | null; onclose: () => void } = $props();

	let naming = $state(false);
	let name = $state('');
	let error = $state<string | null>(null);
	let busy = $state(false);

	// The sheet keeps its content while it slides out.
	let last: Pin | null = null;
	const shown = $derived(pin ? (last = pin) : last);
	const inside = $derived(new Set(shown ? library.inCollections(shown.id).map((c) => c.id) : []));
	const count = (n: number) => `${n} ${n === 1 ? 'pin' : 'pins'}`;

	$effect(() => {
		if (pin) return;
		naming = false;
		name = '';
		error = null;
	});

	function report(r: SaveResult) {
		if (!r.ok) toast(notSaved(r));
		return r.ok;
	}

	async function toggle(c: Collection) {
		if (!shown || busy) return;
		busy = true;
		if (inside.has(c.id)) report((await library.removeFromCollection(c.id, [shown.id])).result);
		else report(await library.save(shown, c.id));
		busy = false;
	}

	async function create() {
		if (!shown || busy) return;
		const wanted = name.trim();
		if (!wanted) {
			error = 'Give the collection a name.';
			return;
		}
		if (library.collections.some((c) => c.name.toLowerCase() === wanted.toLowerCase())) {
			error = 'There is already a collection with this name.';
			return;
		}
		busy = true;
		const { result } = await library.createCollection(wanted.slice(0, 100), [shown]);
		busy = false;
		if (!report(result)) return;
		toast(`Saved in ${wanted}`);
		onclose();
	}
</script>

<Sheet open={pin !== null} title="Choose collection" {onclose}>
	{#if shown}
		<div class="list">
			{#each library.collections as c (c.id)}
				<Row title={c.name} sub={count(c.pinIds.length)} checked={inside.has(c.id)} onclick={() => toggle(c)} />
			{/each}
		</div>
		{#if naming}
			<div class="new">
				<!-- svelte-ignore a11y_autofocus -->
				<Field label="Name of the collection" bind:value={name} {error} maxlength={100} autofocus onsubmit={create} />
				<Button kind="main" wide {busy} onclick={create}>Create and save</Button>
			</div>
		{:else}
			<Row title="New collection" icon="plus" onclick={() => (naming = true)} />
		{/if}
		{#if library.isSaved(shown.id)}
			<Row
				title="Remove from Library"
				sub={inside.size > 0 ? 'Also from its collections' : null}
				icon="delete"
				danger
				onclick={async () => {
					if (shown && (await removePin(shown))) onclose();
				}}
			/>
		{/if}
	{/if}
</Sheet>

<style>
	.new {
		display: grid;
		gap: 12px;
		padding-block: 16px;
	}
</style>
