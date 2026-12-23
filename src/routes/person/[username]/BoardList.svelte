<script lang="ts">
	import { onMount } from 'svelte';
	import type { Board } from '$lib/api/types.ts';
	import type { FullPagedList } from '$lib/list/index.ts';
	import { BoardTile, Button, State } from '$lib/ui/index.ts';
	import { passBoard } from '$lib/passed.ts';
	import { boardPath } from '$lib/paths.ts';
	import { amount, needsAccount } from '../../board/shared.ts';

	interface Props {
		list: FullPagedList<Board>;
		/** Id of the board to give the focus to, asked for once. */
		focus: () => string | null;
		onopen: (board: Board) => void;
		onpins: () => void;
	}
	let { list, focus, onopen, onpins }: Props = $props();

	let grid = $state<HTMLElement>();
	let end = $state<HTMLElement>();
	let news = $state('');

	onMount(() => {
		const id = focus();
		if (id) grid?.querySelector<HTMLElement>(`[data-board="${CSS.escape(id)}"] a`)?.focus({ preventScroll: true });
	});

	$effect(() => {
		// A new watcher after each page reports at once whether the end is still near.
		if (!end || list.phase !== 'ready') return;
		const watcher = new IntersectionObserver(([e]) => e.isIntersecting && void list.more(), { rootMargin: '0px 0px 150%' });
		watcher.observe(end);
		return () => watcher.disconnect();
	});

	let counted = 0;
	$effect(() => {
		const n = list.items.length;
		if (counted > 0 && n > counted) news = `${n - counted} more boards loaded`;
		counted = n;
	});
</script>

{#if list.items.length > 0}
	{#if list.error}<State error={list.error} compact onretry={() => list.retry()} />{/if}
	{#if list.refreshing}<span class="pf-wait refreshing"></span>{/if}
	<ul bind:this={grid} aria-label="Boards">
		{#each list.items as board (board.id)}
			<li data-board={board.id}>
				<BoardTile
					name={board.name}
					sub={amount(board.pinCount, 'pin')}
					covers={board.covers.map((image) => ({ image }))}
					href={boardPath(board)}
					onclick={() => {
						passBoard(board);
						onopen(board);
					}}
				/>
			</li>
		{/each}
	</ul>
	<div class="end" bind:this={end}>
		{#if list.phase === 'more'}
			<span class="pf-wait"></span>
		{:else if list.moreError}
			<State error={list.moreError} compact onretry={() => list.retry()} />
		{:else if list.stalled}
			<Button wide onclick={() => list.retry()}>Look for more</Button>
		{/if}
	</div>
{:else if needsAccount(list.error)}
	<State empty={{ text: 'Pinterest shows these boards only to people with an account.', action: 'See pins', onaction: onpins }} />
{:else if list.error ?? list.moreError}
	<State error={list.error ?? list.moreError} onretry={() => list.retry()} />
{:else if list.stalled}
	<State empty={{ text: 'No boards found so far.', action: 'Look further', onaction: () => void list.retry() }} />
{:else if list.phase === 'end'}
	<State empty={{ text: 'There are no public boards here.', action: 'See pins', onaction: onpins }} />
{:else}
	<State loading oncancel={() => list.cancel()} />
{/if}
<div class="only-spoken" role="status" aria-live="polite">{news}</div>

<style>
	ul {
		display: grid;
		/* Two on a phone, up to four on a tablet, one with very large text. */
		grid-template-columns: repeat(auto-fill, minmax(min(100%, max(8.5rem, 21%)), 1fr));
		gap: 20px 12px;
		margin: 0;
		padding: 0 calc(16px + var(--safe-right)) 0 calc(16px + var(--safe-left));
		list-style: none;
	}
	li {
		min-width: 0;
	}
	.refreshing {
		margin: 0 16px 6px;
	}
	.end {
		min-height: 64px;
		padding: 24px 8px 16px;
	}
</style>
