<script lang="ts">
	import { ICONS, type IconName } from './icons.ts';

	let { name, size = 24 }: { name: IconName; size?: number } = $props();
	const icon: { d: string; fold?: string; mirror?: boolean; width?: number } = $derived(ICONS[name]);
</script>

<svg
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width={icon.width ?? 1.75}
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
	class={{ mirror: icon.mirror }}
>
	<path d={icon.d} />
	{#if icon.fold}<path class="fold" d={icon.fold} />{/if}
</svg>

<style>
	svg {
		display: block;
		flex: none;
	}
	.fold {
		fill: var(--fold-fill, var(--accent));
		stroke: var(--fold-fill, var(--accent));
	}
	:global([dir="rtl"]) .mirror {
		transform: scaleX(-1);
	}
</style>
