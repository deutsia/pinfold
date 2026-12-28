<script lang="ts">
	import type { Pin } from '$lib/api/types.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { columnCount, layout } from '$lib/list/index.ts';
	import { fontScale, onFontScale, pinSize } from '$lib/ui/index.ts';

	interface Props {
		pins: Pin[];
		/** How tall it may get, in pixels. */
		height?: number;
		onclick?: () => void;
	}
	/** The pictures as blocks in their own colours, where the pictures will stand. Nothing is loaded for it. */
	let { pins, height = Infinity, onclick }: Props = $props();

	const SHOWN = 60;
	let width = $state(0);
	let scale = $state(fontScale());
	$effect(() => onFontScale(() => (scale = fontScale())));
	const cols = $derived(columnCount(width, settings.current.tileSize, scale));
	const placed = $derived(layout(pins.slice(0, SHOWN).map(pinSize), { width, cols, gap: 8, margin: 8 }));
</script>

<!-- For screen readers there is a button with words. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="blocks" bind:clientWidth={width} style:height="{Math.min(height, placed.height)}px" aria-hidden="true" {onclick}>
	{#each placed.boxes as b, i (i)}
		<span style="inset-inline-start:{b.x}px;top:{b.y}px;width:{b.w}px;height:{b.h}px;background-color:{pins[i].color}"></span>
	{/each}
</div>

<style>
	.blocks {
		position: relative;
		overflow: hidden;
	}
	span {
		position: absolute;
		border-radius: 6px;
	}
</style>
