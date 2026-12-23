<script lang="ts">
	import type { Snippet } from 'svelte';
	import { library } from '$lib/data/library.svelte.ts';
	import { loadData } from '$lib/data/load.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { applyAppearance, Button } from '$lib/ui/index.ts';
	import './settings.css';

	let { children }: { children: Snippet } = $props();

	let failed = $state(false);

	// The shell loads the data before any screen. This is for the case that it could not: defaults shown here would be lies.
	async function load() {
		failed = false;
		failed = !(await loadData()).ok;
	}
	if (!library.ready) void load();

	$effect(() => {
		if (library.ready) applyAppearance(settings.current);
	});
</script>

{#if library.ready && !failed}
	{@render children()}
{:else if failed}
	<main class="set">
		<h1 class="type-heading">Your settings could not be read</h1>
		<p class="lead">Nothing was changed.</p>
		<div class="after"><Button kind="main" onclick={load}>Try again</Button></div>
	</main>
{/if}
