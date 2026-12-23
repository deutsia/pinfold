<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { library } from '$lib/data/library.svelte.ts';
	import { loadData } from '$lib/data/load.ts';
	import { Button, State } from '$lib/ui/index.ts';

	/** Shows its content only when the library has been read, so that a failed read never looks like an empty library. */
	let { children }: { children: Snippet } = $props();

	let failed = $state(false);
	let busy = $state(false);

	async function load() {
		busy = true;
		failed = !(await loadData()).ok;
		busy = false;
	}
	onMount(() => {
		if (!library.ready) void load();
	});
</script>

{#if library.ready}
	{@render children()}
{:else if failed}
	<div class="failed" role="alert">
		<h2 class="type-heading">Your library could not be read.</h2>
		<p>Nothing was changed or removed. Try again, or close Pinfold and open it again.</p>
		<Button kind="main" {busy} onclick={load}>Try again</Button>
	</div>
{:else}
	<State loading="line" />
{/if}

<style>
	.failed {
		max-width: 32rem;
		padding: 32px 16px;
	}
	p {
		margin-block: 8px 24px;
		color: var(--ink-2);
	}
</style>
