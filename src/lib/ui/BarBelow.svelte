<script lang="ts">
	import type { Snippet } from 'svelte';

	/** A bar that takes the place of the main one while pictures are being chosen. */
	let { label, children }: { label: string; children: Snippet } = $props();
	let height = $state(0);

	// Messages have to sit above this bar, which lies over the main one.
	$effect(() => {
		document.body.style.setProperty('--bar-height', `${height}px`);
		return () => document.body.style.removeProperty('--bar-height');
	});
</script>

<div class="space" style:height="{height}px"></div>
<div class="bar selecting" role="toolbar" aria-label={label} bind:offsetHeight={height}>
	{@render children()}
</div>

<style>
	/* This bar lies over the main one, which must not be reached behind it. */
	:global(body:has(.selecting) nav) {
		visibility: hidden;
	}
	.bar {
		position: fixed;
		inset: auto 0 0;
		z-index: calc(var(--layer-bar) + 1);
		display: flex;
		flex-wrap: wrap;
		min-height: calc(65px + var(--safe-bottom));
		padding: 0 var(--safe-right) var(--safe-bottom) var(--safe-left);
		background: var(--raised);
		border-top: 1px solid var(--line);
	}
	/* Sideways there is little height. */
	@media (max-height: 480px) {
		.bar {
			min-height: calc(49px + var(--safe-bottom));
		}
	}
</style>
