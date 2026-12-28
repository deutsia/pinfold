<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { followName, followTopic, follows } from '$lib/data/follows.svelte.ts';
	import { topicFrom } from '$lib/data/topics.ts';
	import { app, screenKey } from '$lib/app/index.ts';
	import Through from '$lib/app/Through.svelte';
	import { searchTypes } from '$lib/feed/links.ts';
	import Results from '$lib/feed/Results.svelte';
	import { comesBack } from '$lib/feed/comes-back.ts';
	import { instanceOf } from '$lib/instance.ts';
	import { startSearch } from '$lib/feed/search.ts';
	import SearchPanel from '$lib/feed/SearchPanel.svelte';
	import SearchTop from '$lib/feed/SearchTop.svelte';
	import { resultsPath, type SearchType } from '$lib/paths.ts';
	import { FollowButton, overlay, State, TabRow } from '$lib/ui/index.ts';

	const q = $derived((page.url.searchParams.get('q') ?? '').trim());
	/** An instance finds pictures and nothing else. */
	const types = $derived(instanceOf(app.route?.config) ? searchTypes().slice(0, 1) : searchTypes());
	/** The address keeps what was asked for, so that it is back when the instance is off. */
	const type = $derived.by<SearchType>(() => {
		const asked = page.url.searchParams.get('type');
		return types.find((t) => t.key === asked)?.key ?? 'pins';
	});
	// Another search or another kind of results replaces the list without making this screen anew.
	const key = $derived.by(() => {
		const { search } = page.url;
		return `${untrack(screenKey)} ${search} ${type}`;
	});
	const follow = $derived(followTopic(topicFrom(q.slice(0, 100))));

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
</script>

<svelte:head><title>{q || t('place.search')}</title></svelte:head>

<main data-screen="results">
	<div class="top" {@attach comesBack}>
		<SearchTop bind:text onsubmit={search} oninput={() => (editing = true)} onback={() => (editing ? overlay.pop() : history.back())} />
		{#if q !== '' && !editing && types.length > 1}
			<div class="tabs">
				<TabRow label={t('search.kinds')} tabs={types} active={type} onselect={select} />
			</div>
		{/if}
	</div>
	{#if q === ''}
		<h1 class="only-spoken">{t('place.search')}</h1>
		<State empty={{ text: t('search.nothingAsked'), action: t('search.goTo'), href: '/search' }} />
	{:else if editing}
		<h1 class="only-spoken">{t('place.search')}</h1>
		<div class="panel"><SearchPanel {text} onsearch={search} /></div>
	{:else}
		<h1 class="only-spoken"><bdi>{q}</bdi></h1>
		<Through />
		{#if type === 'pins' || type === 'videos'}
			<div class="follow">
				<p class="type-small">{t(follows.isFollowed(follow.key) ? 'follow.onHome' : 'follow.offer', { name: followName(follow) })}</p>
				<FollowButton {follow} kind="line" />
			</div>
		{/if}
		{#key key}<Results {q} {type} screenKey={key} onsearch={(w) => void startSearch(w, type)} />{/key}
	{/if}
</main>

<style>
	/* Leaves with the first pictures and comes back on the way up. */
	.top {
		position: sticky;
		top: 0;
		z-index: var(--layer-bar);
		background: var(--ground);
		transition: translate 200ms var(--ease-out);
	}
	.top:global([data-away]) {
		translate: 0 -100%;
	}
	:global([data-motion='reduced']) .top {
		transition: none;
	}
	@media (prefers-reduced-motion: reduce) {
		.top {
			transition: none;
		}
	}
	.tabs {
		padding-block: 8px;
	}
	.follow {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 4px 12px;
		padding-block: 0 8px;
		padding-inline: 16px 8px;
	}
	.follow p {
		flex: 1 1 8rem;
		min-width: 0;
		color: var(--ink-2);
		overflow-wrap: anywhere;
	}
	.panel {
		padding: 0 calc(16px + var(--safe-right)) 24px calc(16px + var(--safe-left));
	}
</style>
