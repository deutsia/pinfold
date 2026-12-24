<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import type { Snippet } from 'svelte';

	/** Text cut after some lines, with "More" only when there is more. */
	let { lines, children }: { lines: number; children: Snippet } = $props();

	let box: HTMLElement;
	let open = $state(false);
	let cut = $state(false);

	$effect(() => {
		if (open) return;
		const look = () => (cut = box.scrollHeight > box.clientHeight + 2);
		look();
		if (typeof ResizeObserver === 'undefined') return;
		const sizes = new ResizeObserver(look);
		sizes.observe(box);
		return () => sizes.disconnect();
	});
</script>

<div class={['text', { open }]} style:--lines={lines} bind:this={box}>{@render children()}</div>
{#if cut || open}
	<button type="button" class="type-label" aria-expanded={open} onclick={() => (open = !open)}>{t(open ? 'all.less' : 'all.more')}</button>
{/if}

<style>
	.text {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: var(--lines);
		line-clamp: var(--lines);
		overflow: hidden;
		white-space: pre-line;
		overflow-wrap: anywhere;
		user-select: text;
	}
	.open {
		display: block;
	}
	button {
		display: block;
		min-width: 48px;
		min-height: 48px;
		/* The words line up with the text; the area to touch is larger. */
		margin: -8px -8px -12px;
		padding-inline: 8px;
		border-radius: 10px;
		color: var(--accent);
		text-align: start;
		cursor: pointer;
	}
	button:active {
		background: var(--sunk);
	}
</style>
