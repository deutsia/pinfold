<script lang="ts" generics="T extends { id: string }">
	import { t } from '../i18n/index.svelte.ts';
	import { onMount, tick, untrack, type Snippet } from 'svelte';
	import { loadScreen, saveScreen, type FullPagedList } from '../list/index.ts';
	import { Button, State } from '../ui/index.ts';

	interface Props {
		list: FullPagedList<T>;
		screenKey: string;
		/** Names the list for screen readers. */
		label: string;
		empty: string;
		/** Tiles side by side instead of rows. */
		tiles?: boolean;
		item: Snippet<[T]>;
	}
	let { list, screenKey, label, empty, tiles = false, item }: Props = $props();

	let end: HTMLElement;
	let near = false;

	onMount(() => {
		const page = document.scrollingElement ?? document.documentElement;
		const key = screenKey;
		const back = loadScreen<T>(key);
		let top = page.scrollTop;
		const onscroll = () => (top = page.scrollTop);
		void tick().then(() => {
			if (back) page.scrollTop = back.scrollTop;
		});
		window.addEventListener('scroll', onscroll, { passive: true });
		const watch = new IntersectionObserver(
			([e]) => {
				near = e.isIntersecting;
				if (near && list.items.length > 0) void list.more();
			},
			{ rootMargin: '0px 0px 800px 0px' }
		);
		watch.observe(end);
		void list.start();
		return () => {
			window.removeEventListener('scroll', onscroll);
			watch.disconnect();
			const s = list.snapshot(top, null);
			if (s) saveScreen(key, s);
		};
	});

	$effect(() => {
		// The next page may not have filled the screen.
		if (list.phase === 'ready') requestAnimationFrame(() => near && untrack(() => list.more()));
	});
</script>

{#if list.items.length > 0}
	<ul class={{ tiles }} aria-label={label}>
		{#each list.items as it (it.id)}<li>{@render item(it)}</li>{/each}
	</ul>
{:else if list.phase === 'first' || list.phase === 'more'}
	<State loading={tiles ? true : 'line'} oncancel={list.cancel} />
{:else if list.error ?? list.moreError}
	<State error={list.error ?? list.moreError} onretry={() => list.retry()} />
{:else if list.stalled}
	<State empty={{ text: t('all.nothingSoFar') }} onmore={() => void list.retry()} />
{:else if list.phase === 'end'}
	<State empty={{ text: empty }} />
{/if}

<div class={['end', { some: list.items.length > 0 }]} bind:this={end}>
	{#if list.items.length > 0}
		{#if list.phase === 'more'}
			<span class="pf-wait"></span>
		{:else if list.moreError}
			<State error={list.moreError} compact onretry={() => list.retry()} />
		{:else if list.stalled}
			<Button wide onclick={() => list.retry()}>{t('all.lookForMore')}</Button>
		{/if}
	{/if}
</div>

<style>
	ul {
		padding-inline: 16px;
	}
	.tiles {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(calc(50% - 6px), 200px), 1fr));
		gap: 20px 12px;
		padding-top: 4px;
	}
	li {
		min-width: 0;
		hyphens: auto;
	}
	.some {
		min-height: 64px;
		padding: 24px 16px 16px;
	}
</style>
