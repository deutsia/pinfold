<script lang="ts">
	import { list as inOne, t } from '$lib/i18n/index.svelte.ts';
	import { screenKey } from '$lib/app/index.ts';
	import { onMount } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { BoardTile, Field, Header, PinGrid, State } from '$lib/ui/index.ts';
	import { collectionHref, covers, pinCount, pinsOf, savedList, searchLibrary } from '../parts/local.ts';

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
		!asked || nothing
			? ''
			: inOne(
					[
						...(found.collections.length > 0 ? [t('count.collections', { count: found.collections.length })] : []),
						pinCount(found.pins.length)
					],
					{ type: 'unit' }
				)
	);

	onMount(() => {
		if (!asked) input?.focus();
	});
	function keep() {
		scrollTo(0, 0);
		replaceState(asked ? `?q=${encodeURIComponent(query.toWellFormed())}` : location.pathname, page.state);
	}
</script>

<svelte:head><title>{t('place.searchLibrary')}</title></svelte:head>

<Header title={t('place.searchLibrary')} back />
<main data-screen="library-search">
	<div class="field">
		<Field label={t('place.searchLibrary')} type="search" placeholder={t('library.searchPlaceholder')} bind:value={query} bind:input oninput={keep} onclear={keep} onsubmit={() => input?.blur()} />
	</div>
	<p class="only-spoken" role="status">{news}</p>
	{#if nothing}
		<State empty={{ text: t('library.nothingFor', { words: query.trim() }) }} />
	{:else if asked}
		{#if found.collections.length > 0}
			<h2 class="type-section">{t('library.collections')}</h2>
			<ul class="tiles">
				{#each found.collections as c (c.id)}
					<li><BoardTile name={c.name} sub={pinCount(c.pinIds.length)} covers={covers(pinsOf(c))} href={collectionHref(c.id)} /></li>
				{/each}
			</ul>
		{/if}
		{#if found.pins.length > 0}
			<h2 class="type-section">{pinCount(found.pins.length)}</h2>
			<PinGrid {list} filtered={false} folds={false} screenKey={key} label={t('library.found')} />
		{/if}
	{:else}
		<p class="hint">{t('library.searchHint')}</p>
	{/if}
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
