<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { onMount, untrack } from 'svelte';
	import type { PersonRef } from '$lib/api/types.ts';
	import { followBoard } from '$lib/data/follows.svelte.ts';
	import { mayAskPinterest, noteWhoIsAsked, screenKey, waits, whenAskedAgain } from '$lib/app/index.ts';
	import { hidden } from '$lib/data/hidden.svelte.ts';
	import { retryFailed } from '$lib/list/index.ts';
	import { passPerson } from '$lib/passed.ts';
	import { personPath } from '$lib/paths.ts';
	import { fitWords, FollowButton, PinGrid, PullRefresh, State, TabRow } from '$lib/ui/index.ts';
	import Clamped from '../../Clamped.svelte';
	import Face from '../../Face.svelte';
	import HiddenNotice from '../../HiddenNotice.svelte';
	import MoreMenu from '../../MoreMenu.svelte';
	import { collectionOf } from '../../save-board.svelte.ts';
	import { amount, needsAccount, shareAddress } from '../../shared.ts';
	import SaveAll from '../../SaveAll.svelte';
	import TopBar from '../../TopBar.svelte';
	import { visit } from '../../visit.ts';
	import { ALL, BoardModel } from './board.svelte.ts';

	let { username, slug }: { username: string; slug: string } = $props();
	// svelte-ignore state_referenced_locally
	const { key, model } = visit(`board ${username}/${slug}`, () => new BoardModel(username, slug));

	const screen = screenKey();
	/** Opened while an instance was on, which is off now. Nothing is loaded before a tap. */
	const held = $derived(waits(screen));
	$effect(() => noteWhoIsAsked(screen));

	let heading = $state<HTMLElement>();
	const board = $derived(model.board);
	const list = $derived(model.list);
	const error = $derived(model.details.error);
	const owner = $derived<PersonRef>(board?.owner ?? { username: board?.username ?? username, name: '', avatar: null });
	const hiddenOwner = $derived(hidden.people.find((p) => p.username.toLowerCase() === username.toLowerCase()) ?? null);
	const ref = $derived(model.ref);
	const nothing = $derived(!list || list.items.length === 0);
	const gone = $derived(error?.kind === 'not-found' && nothing);
	const sections = $derived(model.sections.value ?? []);
	/** Something to save, and it is known how much. */
	const canSave = $derived((board !== null || collectionOf(model.id ?? '') !== null) && model.id !== null && model.name !== null && !gone && !(nothing && (list?.phase === 'end' || needsAccount(error) || needsAccount(list?.error ?? null))));
	const back = () => window.history.back();

	onMount(() => () => model.pause());
	$effect(() => {
		if (!hiddenOwner && !held) untrack(() => void model.start());
	});
	function tryFailed() {
		// The list asks for the board as well.
		if (!(list && retryFailed(list)) && error) void model.retryDetails();
	}
	whenAskedAgain(() => {
		if (!hiddenOwner && !held) tryFailed();
	});
	function withPinterest() {
		mayAskPinterest(screen);
		// It may have failed while the instance was still on.
		tryFailed();
	}
</script>

{#snippet actions()}
	<div class="actions">
		<FollowButton follow={ref && followBoard(ref)} />
		{#if canSave}<SaveAll id={model.id!} name={model.name!} total={board?.pinCount ?? 0} />{/if}
	</div>
{/snippet}

<svelte:head><title>{model.name ?? t('place.board')}</title></svelte:head>

<PullRefresh onrefresh={() => (hiddenOwner || held ? undefined : model.refresh())}>
	<TopBar name={model.name ?? ''} after={heading}>
		{#snippet actions()}
			<MoreMenu
				title={model.name ?? t('place.board')}
				onrefresh={() => model.refresh()}
				onshare={() => shareAddress(ref?.username ?? username, ref?.slug ?? slug)}
				person={hiddenOwner || !board ? null : owner}
				canRefresh={!hiddenOwner && !held}
			/>
		{/snippet}
	</TopBar>

	<main data-screen="board">
		<div class="head">
			{#if model.name !== null}
				<h1 class="type-title" bind:this={heading} {@attach fitWords(model.name)}><bdi>{model.name}</bdi></h1>
			{:else}
				<h1 class="only-spoken">{t('place.board')}</h1>
			{/if}
			{#if hiddenOwner || held}
				<!-- What is below says the rest. -->
			{:else if board}
				<div class="line">
					<a class="who" href={personPath(owner.username)} onclick={() => passPerson({ ...owner, name: owner.name || owner.username })}>
						<Face person={owner} size={40} />
						<span class="words">
							<span class="type-label"><bdi>{owner.name || owner.username}</bdi></span>
							<span class="type-small count">{t('count.pins', { count: amount(board.pinCount) })}</span>
						</span>
					</a>
				</div>
				{@render actions()}
				{#if board.description}<Clamped text={board.description} />{/if}
			{:else if ref}
				{@render actions()}
			{:else if model.details.loading}
				<div class="wait" aria-hidden="true"><span></span><span></span></div>
			{/if}
		</div>

		{#if hiddenOwner}
			<HiddenNotice person={hiddenOwner} />
		{:else if held}
			<State empty={{ text: t('search.instanceOff'), action: t('link.withPinterest'), onaction: withPinterest }} />
		{:else if gone}
			<State empty={{ text: t('board.gone'), action: t('all.goBack'), onaction: back }} />
		{:else if needsAccount(error) && nothing}
			<State empty={{ text: t('board.needsAccount'), action: t('all.goBack'), onaction: back }} />
		{:else if !list}
			{#if error}
				<State {error} onretry={model.retryDetails} />
			{:else}
				<State loading oncancel={() => model.details.cancel()} />
			{/if}
		{:else}
			{#if error && !list.error}<State {error} compact onretry={model.retryDetails} />{/if}
			{#if model.sections.error}
				<div class="sections">
					<p class="type-small">{t('board.sectionsFailed')}</p>
					<State error={model.sections.error} compact onretry={() => model.sections.load()} />
				</div>
			{:else if sections.length > 0}
				<TabRow
					label={t('board.sections')}
					tabs={[{ key: ALL, label: t('all.everything') }, ...sections.map((s) => ({ key: s.id, label: s.name }))]}
					active={model.section}
					onselect={(s) => model.select(s)}
				/>
			{/if}
			<div class="grid">
				{#key model.section}
					<PinGrid
						{list}
						screenKey={key}
						label={t('board.pictures')}
						empty={{ text: t(model.section === ALL ? 'board.empty' : 'board.sectionEmpty') }}
					/>
				{/key}
			</div>
		{/if}
	</main>
</PullRefresh>

<style>
	.head {
		padding: 0 calc(16px + var(--safe-right)) 0 calc(16px + var(--safe-left));
	}
	h1 {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		overflow: hidden;
		padding-top: 4px;
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px 16px;
		margin-top: 8px;
	}
	.who {
		flex: 1 1 10rem;
		min-width: 0;
		min-height: 48px;
		display: flex;
		align-items: center;
		gap: 12px;
		border-radius: 10px;
		color: var(--ink);
		text-decoration: none;
	}
	.who:active {
		background: var(--sunk);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		max-width: 32rem;
		margin-top: 8px;
	}
	.actions > :global(*) {
		flex: 1 1 9rem;
	}
	/* The name of a collection is cut off instead. */
	.actions > :global(.folding) {
		min-width: 0;
	}
	.actions :global(.button) {
		width: 100%;
		min-height: 52px;
	}
	.words {
		min-width: 0;
	}
	.words span {
		display: block;
	}
	.count,
	.sections p {
		color: var(--ink-2);
	}
	.sections {
		padding-top: 8px;
	}
	.sections p {
		padding-inline: 16px;
	}
	.grid {
		padding-top: 12px;
	}
	.wait span {
		display: block;
		width: 60%;
		height: 2rem;
		border-radius: 6px;
		background: var(--sunk);
	}
	.wait span + span {
		width: 40%;
		height: 1.25rem;
		margin: 16px 0;
	}
</style>
