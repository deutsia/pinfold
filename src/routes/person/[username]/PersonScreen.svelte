<script lang="ts">
	import { facts, t } from '$lib/i18n/index.svelte.ts';
	import { onMount, untrack } from 'svelte';
	import { followPerson } from '$lib/data/follows.svelte.ts';
	import { mayAskPinterest, noteWhoIsAsked, screenKey, waits, whenAskedAgain } from '$lib/app/index.ts';
	import { hidden } from '$lib/data/hidden.svelte.ts';
	import { retryFailed } from '$lib/list/index.ts';
	import { fitWords, FollowButton, PinGrid, PullRefresh, State, TabRow } from '$lib/ui/index.ts';
	import Clamped from '../../board/Clamped.svelte';
	import Face from '../../board/Face.svelte';
	import HiddenNotice from '../../board/HiddenNotice.svelte';
	import MoreMenu from '../../board/MoreMenu.svelte';
	import { amount, needsAccount, shareAddress } from '../../board/shared.ts';
	import TopBar from '../../board/TopBar.svelte';
	import { visit } from '../../board/visit.ts';
	import BoardList from './BoardList.svelte';
	import { PersonModel, type Tab } from './person.svelte.ts';

	let { username }: { username: string } = $props();
	// svelte-ignore state_referenced_locally
	const { key, model } = visit(`person ${username}`, () => new PersonModel(username));

	const screen = screenKey();
	/** Opened while an instance was on, which is off now. Nothing is loaded before a tap, not even the face. */
	const held = $derived(waits(screen));
	$effect(() => noteWhoIsAsked(screen));

	let heading = $state<HTMLElement>();
	const hiddenPerson = $derived(hidden.people.find((p) => p.username.toLowerCase() === username.toLowerCase()) ?? null);
	const person = $derived(model.person ?? hiddenPerson);
	const face = $derived(person ?? { username, name: username, avatar: null });
	const profile = $derived(model.profile);
	const name = $derived(person?.name || person?.username || username);
	const error = $derived(model.details.error);
	const list = $derived(model.tab === 'boards' ? model.boards : model.pins);
	const nothing = $derived(model.boards.items.length + model.pins.items.length === 0);
	const gone = $derived(error?.kind === 'not-found' && nothing);
	const counts = $derived(
		profile
			? facts(
					([[profile.followers, 'count.followers'], [profile.pinCount, 'count.pins'], [profile.boardCount, 'count.boards']] as const)
						.filter(([n]) => n > 0)
						.map(([n, text]) => t(text, { count: amount(n) }))
				)
			: ''
	);

	onMount(() => () => model.pause());
	$effect(() => {
		if (!hiddenPerson && !held) untrack(() => void model.start());
	});
	function tryFailed() {
		// The list asks for the profile as well.
		if (!retryFailed(list) && error) void model.details.load();
	}
	whenAskedAgain(() => {
		if (!hiddenPerson && !held) tryFailed();
	});
	function withPinterest() {
		mayAskPinterest(screen);
		// It may have failed while the instance was still on.
		tryFailed();
	}
</script>

<svelte:head><title>{name}</title></svelte:head>

<PullRefresh onrefresh={() => (hiddenPerson || held ? undefined : model.refresh())}>
	<TopBar {name} after={heading}>
		{#snippet actions()}
			<MoreMenu
				title={name}
				onrefresh={() => model.refresh()}
				onshare={() => shareAddress(person?.username ?? username)}
				person={hiddenPerson || gone ? null : face}
				canRefresh={!hiddenPerson && !held}
			/>
		{/snippet}
	</TopBar>

	<main data-screen="person">
		<div class="head">
			<div class="line">
				<div class="who">
					<Face person={held ? { ...face, avatar: null } : face} size={64} />
					<div class="words">
						<h1 class="type-heading" bind:this={heading} {@attach fitWords(name)}><bdi>{name}</bdi></h1>
						<p class="type-small"><bdi>@{person?.username ?? username}</bdi></p>
					</div>
				</div>
				{#if !hiddenPerson && !held && !gone}<FollowButton follow={person && followPerson(person)} />{/if}
			</div>
			{#if !hiddenPerson && !held}
				{#if counts}
					<p class="type-small counts">{counts}</p>
				{:else if model.details.loading}
					<p class="type-small counts" aria-hidden="true"><span class="wait"></span></p>
				{/if}
				{#if profile?.bio}<Clamped text={profile.bio} />{/if}
			{/if}
		</div>

		{#if hiddenPerson}
			<HiddenNotice person={hiddenPerson} />
		{:else if held}
			<State empty={{ text: t('search.instanceOff'), action: t('link.withPinterest'), onaction: withPinterest }} />
		{:else if gone}
			<State
				empty={{ text: t('person.gone'), action: t('all.goBack'), onaction: () => window.history.back() }}
			/>
		{:else}
			{#if error && !list.error}<State {error} compact onretry={() => model.details.load()} />{/if}
			<TabRow
				label={t('home.whatToShow')}
				tabs={[{ key: 'boards', label: t('person.boards') }, { key: 'pins', label: t('person.pins') }]}
				active={model.tab}
				onselect={(t) => model.select(t as Tab)}
			/>
			<div class="content">
				{#if model.tab === 'boards'}
					<BoardList
						list={model.boards}
						focus={() => model.takeOpened()}
						onopen={(b) => model.open(b)}
						onpins={() => model.select('pins')}
					/>
				{:else if needsAccount(model.pins.error) && model.pins.items.length === 0}
					<State empty={{ text: t('person.pinsNeedAccount') }} />
				{:else}
					<PinGrid list={model.pins} screenKey={key} label={t('person.pinsFrom', { name })} empty={{ text: t('person.noPins') }} />
				{/if}
			</div>
		{/if}
	</main>
</PullRefresh>

<style>
	.head {
		padding: 0 calc(16px + var(--safe-right)) 8px calc(16px + var(--safe-left));
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}
	.who {
		flex: 1 1 11rem;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.words {
		flex: 1;
		min-width: 0;
	}
	h1 {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		overflow: hidden;
	}
	.words p,
	.counts {
		color: var(--ink-2);
	}
	.counts {
		margin-top: 12px;
	}
	.wait {
		display: block;
		width: 70%;
		height: 1.25rem;
		border-radius: 6px;
		background: var(--sunk);
	}
	.content {
		padding-top: 12px;
	}
</style>
