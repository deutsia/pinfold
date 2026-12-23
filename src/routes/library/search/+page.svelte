<script lang="ts">
	import { onMount } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { BoardTile, Field, Header, PinGrid, State } from '$lib/ui/index.ts';
	import Gate from '../parts/Gate.svelte';
	import { collectionHref, covers, number, pinCount, pinsOf, savedList, screenKey, searchLibrary } from '../parts/local.ts';

	// The words stay with this entry of the history, so that going back shows the same results.
	// page.url does not know them: replaceState changes only the real address.
	let query = $state(new URLSearchParams(location.search).get('q') ?? '');
	let input = $state<HTMLInputElement>();
	const found = $derived(searchLibrary(query));
	const list = savedList(() => found.pins);
	const key = screenKey();
	const asked = $derived(query.trim() !== '');
	const nothing = $derived(asked && found.pins.length + found.collections.length === 0);

	const news = $derived(
		!asked || nothing ? '' : [found.collections.length && `${number(found.collections.length)} collections`, pinCount(found.pins.length)].filter(Boolean).join(', ')
	);

	onMount(() => {
		if (!asked) input?.focus();
	});
	function keep() {
		scrollTo(0, 0);
		replaceState(asked ? `?q=${encodeURIComponent(query.toWellFormed())}` : location.pathname, page.state);
	}
</script>

<svelte:head><title>Search the library</title></svelte:head>

<Header title="Search the library" back />
<main data-screen="library-search">
	<div class="field">
		<Field label="Search the library" type="search" placeholder="Titles, people, collections" bind:value={query} bind:input oninput={keep} onclear={keep} onsubmit={() => input?.blur()} />
	</div>
	<Gate>
		<p class="only-spoken" role="status">{news}</p>
		{#if nothing}
			<State empty={{ text: `Nothing saved for “${query.trim()}”.` }} />
		{:else if asked}
			{#if found.collections.length > 0}
				<h2 class="type-section">Collections</h2>
				<ul class="tiles">
					{#each found.collections as c (c.id)}
						<li><BoardTile name={c.name} sub={pinCount(c.pinIds.length)} covers={covers(pinsOf(c))} href={collectionHref(c.id)} /></li>
					{/each}
				</ul>
			{/if}
			{#if found.pins.length > 0}
				<h2 class="type-section">{pinCount(found.pins.length)}</h2>
				<PinGrid {list} filtered={false} screenKey={key} label="Found pins" />
			{/if}
		{:else}
			<p class="hint">This looks only through what you saved. Nothing is sent.</p>
		{/if}
	</Gate>
</main>

<style>
	.field {
		padding: 0 16px 8px;
	}
	h2 {
		padding: 16px 16px 12px;
	}
	.tiles {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(40%, 180px), 1fr));
		gap: 20px 12px;
		padding: 0 16px 8px;
	}
	.hint {
		padding: 8px 16px;
		color: var(--ink-2);
	}
</style>
