<script lang="ts">
	import { list, t } from '$lib/i18n/index.svelte.ts';
	import { onMount, untrack } from 'svelte';
	import Through from '$lib/app/Through.svelte';
	import { ALL, feed } from '$lib/feed/feed.svelte.ts';
	import { instanceOf } from '$lib/instance.ts';
	import { health } from '$lib/instance-health.svelte.ts';
	import { app } from '$lib/app/index.ts';
	import { follows } from '$lib/data/follows.svelte.ts';
	import { Button, Header, IconButton, PinGrid, PullRefresh, pictureTrouble, State, TabRow } from '$lib/ui/index.ts';

	/** What is followed is changed there and nowhere else. */
	const FOLLOWING = '/settings/following';
	let retrying = $state(false);

	const view = $derived(feed.view);
	const sources = $derived(feed.sources);
	const exploring = $derived(feed.exploring);
	const active = $derived(view?.key ?? ALL);
	const failed = $derived(sources.flatMap((s) => {
		const error = feed.failures.get(s.key);
		return error ? [{ ...s, error }] : [];
	}));
	const tabs = $derived([{ key: ALL, label: t('all.everything') }, ...sources.map((s) => ({ key: s.key, label: short(s.name) }))]);
	const whatFailed = $derived(failed.length > 2 ? t('home.failed') : t('home.failedNames', { names: list(failed.map((f) => short(f.name))) }));
	/** Asking again does not bring back what is gone. The list says so beside its name. */
	const mayWork = $derived(failed.some((f) => f.error.kind !== 'not-found'));

	const short = (name: string) => (name.length > 26 ? `${name.slice(0, 24).trimEnd()}…` : name);

	let here = true;
	// Also when Undo changes what is followed while Home is on the screen, or the check of an instance ends and it is turned on.
	$effect(() => {
		void [follows.list, app.route?.epoch];
		untrack(() => void feed.open());
	});
	onMount(() => {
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
	/** One in nine pictures from an instance fails once, so there only those count that failed on every try. */
	const empty = $derived(instanceOf(app.route?.config) ? health.failing : pale);
	/** Once while Home is open, or again after one has come. Nothing is asked when it is known why, or too soon after an error. */
	let asked = false;
	$effect(() => {
		if (!(instanceOf(app.route?.config) ? health.noPictures : pale)) asked = false;
	});
	$effect(() => {
		if (!empty || asked) return;
		asked = true;
		untrack(() => {
			if (!feed.quietError && health.restMs() === 0) void feed.retryQuietly();
		});
	});
	const error = $derived(feed.quietError ?? view?.list.error ?? null);
	const nothingToSee = $derived(error !== null && pale && pictureTrouble.none);

	/** The line above the pictures leaves it to this message then. */
	const says = $derived(active === ALL && feed.quietError !== null && !nothingToSee);
	let lineStays = $state(0);
	let messageHeight = $state(0);
	const top = $derived(says && health.failing ? messageHeight : lineStays);
	function retryQuiet() {
		health.retryPictures();
		return feed.retryQuietly();
	}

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
	async function retryFailed() {
		retrying = true;
		await feed.refresh();
		retrying = false;
	}
</script>

<svelte:head><title>{t('place.home')}</title></svelte:head>

<PullRefresh onrefresh={() => feed.refresh()}>
	<Header title={t('place.home')}>
		{#snippet actions()}
			<IconButton name="refresh" label={t('home.refresh')} onclick={() => feed.refresh()} />
			<IconButton name="settings" label={t('all.openSettings')} href="/settings" />
		{/snippet}
	</Header>
	<main data-screen="home" style:--said="{top}px">
		<Through quiet={says} bind:stays={lineStays} />
		{#if view}
			{#if exploring}
				<div class="intro">
					<p class="type-small">{t(follows.list.length > 0 ? 'home.paused' : 'home.nothing')}</p>
					<Button kind="quiet" href={FOLLOWING}>{t('home.followTopics')}</Button>
				</div>
			{:else}
				<TabRow label={t('home.whatToShow')} {tabs} {active} onselect={select}>
					{#snippet end()}<Button kind="quiet" href={FOLLOWING}>{t('home.edit')}</Button>{/snippet}
				</TabRow>
			{/if}
			{#if active === ALL}
				{#if says}
					<div class={{ stays: health.failing }} bind:clientHeight={messageHeight}><State error={feed.quietError} compact onretry={retryQuiet} /></div>
				{/if}
				{#if failed.length > 0 && view.list.items.length > 0 && !view.list.error}
					<div class="failed" role="status">
						<p class="type-small">{whatFailed}</p>
						{#if mayWork}
							<Button kind="quiet" busy={retrying} onclick={retryFailed}>{t('all.tryAgain')}</Button>
						{:else}
							<Button kind="quiet" href={FOLLOWING}>{t('home.showFailed')}</Button>
						{/if}
					</div>
				{/if}
				{#if feed.newCount > 0}
					<div class="new"><Button onclick={showNew}>{t('home.new', { count: feed.newCount })}</Button></div>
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
		padding-block: 4px;
		/* A button that wraps below has the same margin inside. */
		padding-inline-start: 8px;
	}
	/* The boxes further down are just as empty and leave the words to this. */
	.stays {
		position: sticky;
		top: var(--safe-top);
		z-index: calc(var(--layer-bar) - 1);
		background: var(--ground);
	}
	/* Over the pictures, so that they stay where they are, and there wherever somebody has scrolled to. */
	.new {
		position: sticky;
		top: calc(8px + var(--safe-top) + var(--said));
		z-index: var(--layer-bar);
		display: flex;
		justify-content: center;
		height: 0;
		margin-inline: 16px;
	}
	.new :global(.button) {
		flex: none;
		max-width: 100%;
		height: max-content;
		background: var(--raised);
	}
	.new :global(.button:active) {
		background: var(--sunk);
	}
	.grid {
		padding-top: 4px;
	}
</style>
