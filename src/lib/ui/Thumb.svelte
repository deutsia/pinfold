<script lang="ts">
	import type { Pin } from '../api/types.ts';
	import Picture from './Picture.svelte';

	/** A small picture beside its name. Without a pin only its place. */
	let { pin, size, own }: { pin?: Pin | null; size: number; /** As in Picture. */ own?: boolean } = $props();
</script>

<span class="thumb" style:width="{size}px" style:height="{size}px">
	{#if pin}<Picture set={pin.image} color={pin.color} width={size} {own} quiet />{/if}
</span>

<style>
	.thumb {
		position: relative;
		flex: none;
		overflow: hidden;
		border-radius: 5px;
		background: var(--sunk);
	}
</style>
