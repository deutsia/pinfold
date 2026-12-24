<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { followTopic, follows, topicKey } from '$lib/data/follows.svelte.ts';
	import { topicFrom } from '$lib/data/topics.ts';
	import { screenKey } from '$lib/app/index.ts';
	import { searchTypes } from '$lib/feed/links.ts';
	import Results from '$lib/feed/Results.svelte';
	import { startSearch } from '$lib/feed/search.ts';
	import SearchPanel from '$lib/feed/SearchPanel.svelte';
	import SearchTop from '$lib/feed/SearchTop.svelte';
	import { resultsPath, type SearchType } from '$lib/paths.ts';
	import { Button, notSaved, overlay, State, TabRow, toast } from '$lib/ui/index.ts';

	const q = $derived((page.url.searchParams.get('q') ?? '').trim());
	const type = $derived.by<SearchType>(() => {
		const asked = page.url.searchParams.get('type');
		return searchTypes().find((t) => t.key === asked)?.key ?? 'pins';
	});
	// Another search or another kind of results replaces the list without making this screen anew.
	const key = $derived.by(() => {
		const { search } = page.url;
		return `${untrack(screenKey)} ${search}`;
	});
	const followed = $derived(follows.isFollowed(topicKey(topicFrom(q).name)));

	let text = $state('');
	let editing = $state(false);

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
		const r = await follows.toggle(followTopic(topicFrom(q.slice(0, 100))));
		if (!r.ok) return toast(notSaved(r));
		toast(t(was ? 'follow.stopped' : 'follow.startedSearch', { name: q }));
	}
</script>

<svelte:head><title>{q || t('place.search')}</title></svelte:head>

<main data-screen="results">
	<SearchTop bind:text onsubmit={search} oninput={() => (editing = true)} onback={() => (editing ? overlay.pop() : history.back())} />
	{#if q === ''}
		<h1 class="only-spoken">{t('place.search')}</h1>
		<State empty={{ text: t('search.nothingAsked'), action: t('search.goTo'), href: '/search' }} />
	{:else if editing}
		<h1 class="only-spoken">{t('place.search')}</h1>
		<div class="panel"><SearchPanel {text} onsearch={search} /></div>
	{:else}
		<div class="tabs">
			<TabRow label={t('search.kinds')} tabs={searchTypes()} active={type} onselect={select} />
		</div>
		<div class="name">
			<h1 class="type-section"><bdi>{q}</bdi></h1>
			{#if type === 'pins' || type === 'videos'}
				<Button kind="quiet" icon={followed ? 'check' : 'plus'} onclick={follow}>{t(followed ? 'board.following' : 'board.follow')}</Button>
			{/if}
		</div>
		{#key key}<Results {q} {type} screenKey={key} onsearch={(w) => void startSearch(w, type)} />{/key}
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
		padding-inline: calc(16px + var(--safe-start)) calc(8px + var(--safe-end));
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
