<script lang="ts">
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	/** Two lines in a Button, with an icon that says what a tap opens. */
	let { title, sub, icon }: { title: string; sub: string; icon?: IconName } = $props();
</script>

<span class={['two', { middle: !icon }]}>
	<span>{title}<span class="sub"><bdi>{sub}</bdi></span></span>
	{#if icon}<Icon name={icon} size={18} />{/if}
</span>

<style>
	.two {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 4px;
		text-align: start;
	}
	.middle {
		justify-content: center;
		text-align: center;
	}
	.two > span {
		min-width: 0;
	}
	.sub {
		display: block;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-size: 0.8125rem;
		font-weight: 550;
		line-height: calc(1.1rem * var(--tall));
		font-variant-numeric: tabular-nums;
	}
	:global(.words:has(> .two)) {
		flex: 1;
	}
	:global(.button.button:has(.two)) {
		min-height: 52px;
		/* The icon stays clear of a folded corner. */
		padding: 4px 22px 4px 14px;
	}
	:global(.button.button:has(.middle)) {
		padding: 4px 8px;
	}
</style>
