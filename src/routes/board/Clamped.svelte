<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { Button } from '$lib/ui/index.ts';

	/** Two lines, and "More" when there is more. */
	let { text }: { text: string } = $props();

	let node: HTMLElement;
	let open = $state(false);
	let long = $state(false);

	$effect(() => {
		void text;
		const measure = () => {
			if (!open) long = node.scrollHeight > node.clientHeight + 2;
		};
		const sizes = new ResizeObserver(measure);
		sizes.observe(node);
		return () => sizes.disconnect();
	});
</script>

<div class={{ long }}>
	<p bind:this={node} class={{ open }} dir="auto">{text}</p>
	{#if long}
		<Button kind="quiet" aria-expanded={open} onclick={() => (open = !open)}>{t(open ? 'all.less' : 'all.more')}</Button>
	{/if}
</div>

<style>
	div {
		margin-top: 8px;
	}
	p {
		white-space: pre-line;
	}
	p:not(.open) {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
	}
	/* The word, not its touch area, lines up with the text. */
	.long :global(button) {
		margin-block: -4px;
		margin-inline-start: -9.5px;
	}
</style>
