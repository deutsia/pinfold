<script lang="ts">
	import { startSearch } from '$lib/feed/search.ts';
	import SearchPanel from '$lib/feed/SearchPanel.svelte';
	import SearchTop from '$lib/feed/SearchTop.svelte';

	let text = $state('');
</script>

<svelte:head><title>Search</title></svelte:head>

<main data-screen="search">
	<h1 class="only-spoken">Search</h1>
	<SearchTop bind:text onsubmit={(q) => void startSearch(q)} />
	<div class="panel"><SearchPanel {text} onsearch={(q) => void startSearch(q)} /></div>
</main>

<style>
	.panel {
		padding: 0 calc(16px + var(--safe-right)) 24px calc(16px + var(--safe-left));
	}
</style>
