<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { followName, followTopic, follows } from '$lib/data/follows.svelte.ts';
	import { topicFrom } from '$lib/data/topics.ts';
	import { app, mayAskPinterest, noteWhoIsAsked, screenKey, waits, whenAskedAgain } from '$lib/app/index.ts';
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
	const screen = $derived.by(() => {
		void page.url;
		return untrack(screenKey);
	});
	const key = $derived(`${screen} ${page.url.search} ${type}`);
	/** Searched through an instance that is off now. Nothing is sent before a tap. */
	const held = $derived(waits(screen));
	const follow = $derived(followTopic(topicFrom(q.slice(0, 100))));

	let text = $state('');
	let editing = $state(false);
	/** Other words are being typed, not the ones that only the instance has seen. */
	let otherWords = $state(false);

	$effect(showResults);
	whenAskedAgain(showResults);
	$effect(() => {
		void page.url;
		noteWhoIsAsked(screen);
	});
	$effect(() => {
		// Back leaves the suggestions before it leaves the results.
		if (!editing) return;
		return untrack(() => overlay.push(showResults));
	});

	function showResults() {
		text = q;
		editing = false;
	}
	function oninput() {
		if (!editing) otherWords = false;
		editing = true;
		// The field was emptied, or everything in it replaced.
		if (text.trim().length < 2) otherWords = true;
	}
	const withPinterest = () => void mayAskPinterest(screen);
	function search(words: string) {
		if (words.trim() !== q) return void startSearch(words, type);
		editing = false;
		if (held) withPinterest();
	}
	const select = (key: string) => goto(resultsPath(q, key as SearchType), { replaceState: true, noScroll: true, keepFocus: true });
</script>

<svelte:head><title>{q || t('place.search')}</title></svelte:head>

<main data-screen="results">
	<div class="top" {@attach comesBack}>
		<SearchTop bind:text onsubmit={search} {oninput} onback={() => (editing ? overlay.pop() : history.back())} />
		{#if q !== '' && !editing && !held && types.length > 1}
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
		<div class="panel"><SearchPanel {text} quiet={held && !otherWords} onsearch={search} /></div>
	{:else}
		<h1 class="only-spoken"><bdi>{q}</bdi></h1>
		{#if held}
			<State empty={{ text: t('search.instanceOff'), action: t('search.withPinterest'), onaction: withPinterest }} />
		{:else}
			<Through />
			{#if type === 'pins' || type === 'videos'}
				<div class="follow">
					<p class="type-small">{t(follows.isFollowed(follow.key) ? 'follow.onHome' : 'follow.offer', { name: followName(follow) })}</p>
					<FollowButton {follow} kind="line" />
				</div>
			{/if}
			{#key key}<Results {q} {type} screenKey={key} onsearch={(w) => void startSearch(w, type)} />{/key}
		{/if}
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
