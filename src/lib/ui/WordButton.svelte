<script lang="ts">
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	interface Props extends HTMLButtonAttributes {
		icon: IconName;
		word: string;
		/** Says more than the word and contains it: "Download picture". */
		label?: string;
		/** filled: in a row of equal ones. over: on a picture. */
		kind?: 'plain' | 'filled' | 'over';
	}
	/** An icon with its word below. */
	let { icon, word, label, kind = 'plain', ...rest }: Props = $props();
</script>

<button type="button" {...rest} class={kind} aria-label={label}>
	<Icon name={icon} />
	<span>{word}</span>
</button>

<style>
	button {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 3px;
		min-width: 72px;
		min-height: 52px;
		padding: 2px 6px;
		border-radius: 10px;
		cursor: pointer;
	}
	span {
		font-size: min(0.8125rem, 22px);
		line-height: calc(1.25 * var(--tall));
		font-weight: 600;
	}
	button:active {
		background: var(--sunk);
	}
	.filled {
		flex: 1 1 auto;
		min-width: 84px;
		min-height: 64px;
		background: var(--sunk);
	}
	.filled:active {
		background: var(--line);
	}
	.over {
		background: var(--scrim);
	}
	.over:active {
		background: #0f0b0b;
	}
	.over:focus-visible {
		outline-color: #fff;
		outline-offset: -4px;
	}
</style>
