<script lang="ts">
	import { list, t } from '$lib/i18n/index.svelte.ts';
	import { onMount, untrack } from 'svelte';
	import EditSources from '$lib/feed/EditSources.svelte';
	import { ALL, feed } from '$lib/feed/feed.svelte.ts';
	import { Button, describe, Header, IconButton, PinGrid, PullRefresh, pictureTrouble, Row, Sheet, State, TabRow } from '$lib/ui/index.ts';

	let editing = $state(false);
	let showingFailures = $state(false);

	const view = $derived(feed.view);
	const sources = $derived(feed.sources);
	const exploring = $derived(feed.exploring);
	const active = $derived(view?.key ?? ALL);
	const failed = $derived(sources.flatMap((s) => {
		const error = feed.failures.get(s.key);
		return error ? [{ ...s, error }] : [];
	}));
	const tabs = $derived([{ key: ALL, label: t('all.everything') }, ...sources.map((s) => ({ key: s.key, label: short(s.name) }))]);
	const today = $derived(list(sources.map((s) => s.name)));

	const short = (name: string) => (name.length > 26 ? `${name.slice(0, 24).trimEnd()}…` : name);

	let here = true;
	onMount(() => {
		void feed.open();
		// Nothing is taken away from under a finger. From then on the button says that there is something new.
		const touch = () => (feed.untouched = false);
		const kinds = ['pointerdown', 'keydown', 'scroll', 'focusin'] as const;
		// By then a finger is probably on its way.
		const late = setTimeout(touch, 4000);
		for (const kind of kinds) addEventListener(kind, touch, { passive: true, capture: true });
		return () => {
			here = false;
			clearTimeout(late);
			for (const kind of kinds) removeEventListener(kind, touch, { capture: true });
			touch();
		};
	});
	$effect(() => {
		if (feed.untouched && feed.newCount > 0 && active === ALL) untrack(showNew);
	});
	// Pictures from the last time are shown at once, and nothing else would say why they stay empty.
	const pale = $derived(pictureTrouble.many);
	$effect(() => {
		if (pale) void untrack(feed.retryQuietly);
	});
	const error = $derived(feed.quietError ?? view?.list.error ?? null);
	const nothingToSee = $derived(error !== null && pale && pictureTrouble.none);

	function select(key: string) {
		// The grid of the other source then goes to its own place.
		if (key !== active) scrollTo(0, 0);
		feed.select(key);
	}
	function showNew() {
		feed.showNew();
		scrollTo(0, 0);
	}
	/** While nothing is on the screen, what was found does not wait behind a button. */
	async function retryAll() {
		if (!feed.quietError) return view?.list.retry();
		await feed.retryQuietly();
		if (here && active === ALL && pictureTrouble.none && feed.newCount > 0) showNew();
	}
	function doneEditing() {
		editing = false;
		void feed.open();
	}
</script>

<svelte:head><title>{t(exploring ? 'place.explore' : 'place.home')}</title></svelte:head>

<PullRefresh onrefresh={() => feed.refresh()}>
	<Header title={t(exploring ? 'place.explore' : 'place.home')}>
		{#snippet actions()}
			{#if feed.newCount > 0 && active === ALL}
				<Button kind="quiet" onclick={showNew}><span class="count">{t('home.new', { count: feed.newCount })}</span></Button>
			{:else}
				<IconButton name="refresh" label={t('home.refresh')} onclick={() => feed.refresh()} />
			{/if}
			<IconButton name="settings" label={t('all.openSettings')} href="/settings" />
		{/snippet}
	</Header>
	<main data-screen="home">
		{#if view}
			{#if exploring}
				<div class="intro">
					<p class="type-small">{t('home.today', { topics: today })}</p>
					<Button kind="quiet" onclick={() => (editing = true)}>{t('home.chooseTopics')}</Button>
				</div>
			{:else}
				<TabRow label={t('home.whatToShow')} {tabs} {active} onselect={select}>
					{#snippet end()}<IconButton name="edit" label={t('home.edit')} onclick={() => (editing = true)} />{/snippet}
				</TabRow>
			{/if}
			{#if active === ALL}
				{#if feed.quietError && !nothingToSee}<State error={feed.quietError} compact onretry={feed.retryQuietly} />{/if}
				{#if failed.length > 0 && view.list.items.length > 0 && !view.list.error}
					<div class="failed" role="status">
						<p class="type-small">{t('home.failed')}</p>
						<Button kind="quiet" onclick={() => (showingFailures = true)}>{t('home.showFailed')}</Button>
					</div>
				{/if}
			{/if}
			{#if active === ALL && nothingToSee}
				<State {error} onretry={retryAll} />
			{:else}
			<div class="grid">
				{#key view.screen}
					<PinGrid
						list={view.list}
						screenKey={view.screen}
						empty={{ text: t('home.empty'), action: t('search.action'), href: '/search' }}
					/>
				{/key}
			</div>
			{/if}
		{/if}
	</main>
</PullRefresh>

<EditSources open={editing} onclose={doneEditing} />

<Sheet open={showingFailures} title={t('home.failedTitle')} onclose={() => (showingFailures = false)}>
	{#each failed as f (f.key)}
		<Row title={f.name} sub={describe(f.error.kind).short} />
	{/each}
	{#snippet footer()}
		<Button
			kind="main"
			wide
			onclick={() => {
				showingFailures = false;
				void feed.refresh();
			}}
		>
			{t('all.tryAgain')}
		</Button>
	{/snippet}
</Sheet>

<style>
	.intro,
	.failed {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		column-gap: 8px;
		min-height: 48px;
		padding-inline: calc(8px + var(--safe-start)) calc(8px + var(--safe-end));
		color: var(--ink-2);
	}
	.intro p,
	.failed p {
		flex: 1 1 9rem;
		/* A button that wraps below has the same margin inside. */
		padding-inline-start: 8px;
	}
	/* Fits beside the title at 200% text. */
	.count {
		font-size: min(1rem, 26px);
		white-space: nowrap;
	}
	.grid {
		padding-top: 4px;
	}
</style>
