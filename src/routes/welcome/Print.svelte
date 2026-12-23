<script lang="ts">
	import type { Drawing } from './art.ts';

	/** A drawing on paper. Folding its corner is the sign of a picture that is kept. */
	let { art, folded = false, check = false }: { art: Drawing; folded?: boolean; check?: boolean } = $props();
</script>

<span class={['print', { folded }]} aria-hidden="true">
	<svg class="paper" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" style:background={art.ground} fill="none" stroke-linecap="round" stroke-linejoin="round">
		{#each art.shapes as [d, color, line], i (i)}
			<path {d} style:fill={line ? null : color} style:stroke={line ? color : null} stroke-width={line} />
		{/each}
	</svg>
	{#if folded}
		<span class="flap">
			{#if check}<svg viewBox="0 0 24 24" fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>{/if}
		</span>
	{/if}
</span>

<style>
	.print {
		position: relative;
		display: block;
		overflow: hidden;
		border-radius: 6px;
	}
	.paper {
		display: block;
		width: 100%;
		height: 100%;
	}
	.folded .paper {
		clip-path: polygon(0 0, calc(100% - var(--fold)) 0, 100% var(--fold), 100% 100%, 0 100%);
		animation: cut 220ms var(--fold-wait, 0ms) var(--ease-out) backwards;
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
		transform-origin: top right;
		animation: fold 220ms var(--fold-wait, 0ms) var(--ease-out) backwards;
	}
	.flap svg {
		position: absolute;
		left: 7%;
		bottom: 7%;
		width: 48%;
		stroke: var(--on-accent);
	}
	@keyframes cut {
		from {
			clip-path: polygon(0 0, 100% 0, 100% 0, 100% 100%, 0 100%);
		}
	}
	@keyframes fold {
		from {
			transform: scale(0);
		}
	}
	:global([data-motion='reduced']) :is(.paper, .flap) {
		animation: none;
	}
	@media (prefers-reduced-motion: reduce) {
		.paper,
		.flap {
			animation: none;
		}
	}
</style>
