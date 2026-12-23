<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { followTopic, follows, topicKey } from '$lib/data/follows.svelte.ts';
	import { resultsPath, SEARCH_TYPES, type SearchType } from '$lib/feed/links.ts';
	import { dataReady } from '$lib/feed/ready.ts';
	import Results from '$lib/feed/Results.svelte';
	import { startSearch } from '$lib/feed/search.ts';
	import SearchPanel from '$lib/feed/SearchPanel.svelte';
	import SearchTop from '$lib/feed/SearchTop.svelte';
	import { Button, notSaved, overlay, State, TabRow, toast } from '$lib/ui/index.ts';

	const q = $derived((page.url.searchParams.get('q') ?? '').trim());
	const type = $derived.by<SearchType>(() => {
		const asked = page.url.searchParams.get('type');
		return SEARCH_TYPES.find((t) => t.key === asked)?.key ?? 'pins';
	});
	// The number of the history entry keeps two visits to the same search apart.
	const screenKey = $derived(`${page.url.search}#${history.state?.['sveltekit:history'] ?? 0}`);
	const followed = $derived(follows.isFollowed(topicKey(q)));

	let text = $state('');
	let ready = $state(false);
	let editing = $state(false);

	onMount(() => void dataReady().then(() => (ready = true)));
	$effect(() => {
		text = q;
		editing = false;
	});
	$effect(() => {
		// Back leaves the suggestions before it leaves the results.
		if (!editing) return;
		return untrack(() =>
			overlay.push(() => {
				text = q;
				editing = false;
			})
		);
	});

	function search(words: string) {
		if (words.trim() === q) editing = false;
		else void startSearch(words, type);
	}
	const select = (key: string) => goto(resultsPath(q, key as SearchType), { replaceState: true, noScroll: true, keepFocus: true });

	async function follow() {
		const was = followed;
		const r = await follows.toggle(followTopic({ id: null, name: q.slice(0, 100) }));
		if (!r.ok) return toast(notSaved(r));
		toast(was ? `No longer following ${q}` : `Following ${q}. Its pictures are on Home.`);
	}
</script>

<svelte:head><title>{q || 'Search'}</title></svelte:head>

<main data-screen="results">
	<SearchTop bind:text onsubmit={search} oninput={() => (editing = true)} onback={() => (editing ? overlay.pop() : history.back())} />
	{#if q === ''}
		<h1 class="only-spoken">Search</h1>
		<State empty={{ text: 'There is nothing to search for.', action: 'Go to Search', href: '/search' }} />
	{:else if editing}
		<h1 class="only-spoken">Search</h1>
		<div class="panel"><SearchPanel {text} onsearch={search} /></div>
	{:else}
		<div class="tabs">
			<TabRow label="Kind of results" tabs={[...SEARCH_TYPES]} active={type} onselect={select} />
		</div>
		<div class="name">
			<h1 class="type-section">{q}</h1>
			{#if type === 'pins' || type === 'videos'}
				<Button kind="quiet" icon={followed ? 'check' : 'plus'} onclick={follow}>{followed ? 'Following' : 'Follow'}</Button>
			{/if}
		</div>
		{#if ready}
			{#key screenKey}<Results {q} {type} {screenKey} onsearch={(w) => void startSearch(w, type)} />{/key}
		{/if}
	{/if}
</main>

<style>
	.tabs {
		padding-top: 8px;
	}
	.name {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 56px;
		padding-inline: calc(16px + var(--safe-left)) calc(8px + var(--safe-right));
	}
	h1 {
		flex: 1;
		min-width: 0;
		padding-block: 8px;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
	}
	.panel {
		padding: 0 calc(16px + var(--safe-right)) 24px calc(16px + var(--safe-left));
	}
</style>
