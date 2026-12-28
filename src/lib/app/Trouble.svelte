<script lang="ts">
	import type { Snippet } from 'svelte';
	import { fitWords } from '../ui/index.ts';

	/** A whole screen for when there is nothing else to show. */
	let { title, text, children, more }: { title: string; text?: string; children: Snippet; more?: Snippet } = $props();
</script>

<main>
	<div class="words">
		<h1 class="type-title" {@attach fitWords(title)}>{title}</h1>
		{#if text}<p>{text}</p>{/if}
		<div class="buttons">{@render children()}</div>
	</div>
	{@render more?.()}
</main>

<style>
	main {
		padding: calc(64px + var(--safe-top)) var(--safe-right) calc(32px + var(--safe-bottom)) var(--safe-left);
	}
	.words {
		max-width: 32rem;
		padding-inline: 16px;
	}
	h1 {
		text-wrap: balance;
	}
	p {
		margin-top: 12px;
		color: var(--ink-2);
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 24px;
	}
</style>
