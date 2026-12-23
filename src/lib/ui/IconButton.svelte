<script lang="ts">
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	interface Props extends Omit<HTMLButtonAttributes, 'name'> {
		name: IconName;
		/** What it does: a verb and an object, "Download picture". */
		label: string;
		size?: number;
		/** Set for switches such as sound: the name stays, the state is announced. */
		pressed?: boolean;
		/** Floats over a picture. */
		over?: boolean;
		href?: string;
	}
	let { name, label, size = 24, pressed, over = false, href, ...rest }: Props = $props();
</script>

{#if href}
	<a {href} class={['icon-button', { over }]} aria-label={label}><Icon {name} {size} /></a>
{:else}
	<button type="button" {...rest} class={['icon-button', { over }]} aria-label={label} aria-pressed={pressed}>
		<Icon {name} {size} />
	</button>
{/if}

<style>
	.icon-button {
		display: grid;
		place-items: center;
		flex: none;
		width: 48px;
		height: 48px;
		border-radius: 10px;
		color: inherit;
		cursor: pointer;
		transition: background-color 80ms linear;
	}
	.icon-button:active {
		background: var(--sunk);
	}
	.icon-button:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.over,
	.over:active {
		position: relative;
		border-radius: 50%;
		background: none;
		color: #fff;
		isolation: isolate;
	}
	/* 44 dp drawn, 48 dp to touch. */
	.over::before {
		content: '';
		position: absolute;
		inset: 2px;
		border-radius: 50%;
		background: var(--scrim);
		z-index: -1;
	}
	.over:active::before {
		background: #0f0b0b;
	}
	.over:focus-visible {
		outline-color: #fff;
		outline-offset: -4px;
	}
</style>
