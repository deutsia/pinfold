<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import type { Snippet } from 'svelte';
	import { fitWords } from './fit-words.ts';
	import IconButton from './IconButton.svelte';

	interface Props {
		title: string;
		/** Shows the back arrow and the smaller title. True goes back in history. */
		back?: boolean | (() => void);
		/** Draws a cross instead of the arrow, where leaving gives something up. */
		close?: boolean;
		actions?: Snippet;
		/** Stays at the top while the page scrolls. */
		sticky?: boolean;
	}
	let { title, back = false, close = false, actions, sticky = false }: Props = $props();
</script>

<header class={{ sub: back, sticky }}>
	{#if back}
		<IconButton name={close ? 'close' : 'back'} label={t(close ? 'all.close' : 'all.goBack')} onclick={() => (typeof back === 'function' ? back() : window.history.back())} />
	{/if}
	<h1 class={back ? 'type-heading' : 'type-title'} {@attach fitWords(title)}><bdi>{title}</bdi></h1>
	{@render actions?.()}
</header>

<style>
	header {
		display: flex;
		align-items: center;
		min-height: calc(64px + var(--safe-top));
		padding-block: var(--safe-top) 0;
		padding-inline: calc(16px + var(--safe-start)) calc(4px + var(--safe-end));
		background: var(--ground);
		color: var(--ink);
	}
	.sub {
		padding-inline-start: calc(4px + var(--safe-start));
	}
	.sticky {
		position: sticky;
		top: 0;
		z-index: var(--layer-bar);
	}
	h1 {
		flex: 1;
		min-width: 0;
		padding-block: 8px;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		overflow: hidden;
	}
	.sub h1 {
		padding-inline-start: 4px;
	}
	/* As far from the edge as the page below it. */
	h1:last-child {
		padding-inline-end: 12px;
	}
	/* Sideways there is little height. */
	@media (max-height: 480px) {
		header {
			min-height: calc(48px + var(--safe-top));
		}
		h1 {
			-webkit-line-clamp: 2;
			line-clamp: 2;
		}
	}
</style>
