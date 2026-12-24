<script lang="ts">
	import type { Pin } from '$lib/api/types.ts';
	import { layout } from '$lib/list/index.ts';
	import { pinSize } from '$lib/ui/index.ts';

	/** The pins as blocks in their own colours. Nothing is loaded for it. */
	let { pins }: { pins: Pin[] } = $props();

	const HEIGHT = 148;
	const SHOWN = 40;
	let width = $state(0);
	const cols = $derived(Math.max(5, Math.round(width / 60)));
	const placed = $derived(layout(pins.slice(0, SHOWN).map(pinSize), { width, cols, gap: 4 }));
</script>

<div class="swatches" bind:clientWidth={width} style:height="{Math.min(HEIGHT, placed.height)}px" aria-hidden="true">
	{#each placed.boxes as b, i (i)}
		<span style="inset-inline-start:{b.x}px;top:{b.y}px;width:{b.w}px;height:{b.h}px;background-color:{pins[i].color}"></span>
	{/each}
</div>

<style>
	.swatches {
		position: relative;
		overflow: hidden;
		border-radius: 6px;
	}
	span {
		position: absolute;
		border-radius: 3px;
	}
</style>
