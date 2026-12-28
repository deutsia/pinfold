<script lang="ts">
	import type { Snippet } from 'svelte';

	/** Around a Button: folds its corner once something is saved, like the pictures in lists. */
	let { on, small = false, children }: { on: boolean; small?: boolean; children: Snippet } = $props();
</script>

<div class={['folding', { on, small }]}>
	{@render children()}
	<span class="flap"></span>
</div>

<style>
	.folding {
		--fold: 20px;
		position: relative;
	}
	.small {
		--fold: 14px;
	}
	.folding :global(.button) {
		clip-path: polygon(0 0, 100% 0, 100% 0, 100% 100%, 0 100%);
		transition:
			clip-path 220ms var(--ease-out),
			background-color 80ms linear;
	}
	.on :global(.button) {
		clip-path: polygon(0 0, calc(100% - var(--fold)) 0, 100% var(--fold), 100% 100%, 0 100%);
	}
	/* The focus ring would be cut off with the corner. */
	.folding :global(.button:focus-visible) {
		outline-offset: -5px;
	}
	.folding :global(.main:focus-visible) {
		outline-color: var(--on-accent);
	}
	.flap {
		position: absolute;
		top: 0;
		right: 0;
		width: var(--fold);
		height: var(--fold);
		border-radius: 0 0 0 4px;
		background: var(--accent);
		clip-path: polygon(0 0, 100% 100%, 0 100%);
		transform: scale(0);
		transform-origin: top right;
		transition: transform 220ms var(--ease-out);
		pointer-events: none;
	}
	.on .flap {
		transform: none;
	}
	:global([data-motion='reduced']) .folding :global(.button),
	:global([data-motion='reduced']) .flap {
		transition: none;
	}
	@media (prefers-reduced-motion: reduce) {
		.folding :global(.button),
		.flap {
			transition: none;
		}
	}
</style>
