<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	interface Props extends Omit<HTMLButtonAttributes, 'disabled'> {
		/** main: the one important action. plain: outlined. quiet: words only. danger: outlined, must name what it destroys. */
		kind?: 'main' | 'plain' | 'quiet' | 'danger';
		busy?: boolean;
		disabled?: boolean;
		icon?: IconName;
		href?: string;
		/** Takes the whole width. */
		wide?: boolean;
		children: Snippet;
	}
	let { kind = 'plain', busy = false, disabled = false, icon, href, wide = false, children, onclick, ...rest }: Props = $props();
</script>

{#snippet inside()}
	{#if icon}<Icon name={icon} size={20} />{/if}
	<span class="words">{@render children()}</span>
	{#if busy}<span class={['pf-wait', { 'on-main': kind === 'main' }]}></span>{/if}
{/snippet}

{#if href}
	<a {href} class={['type-label button', kind, { wide }]}>{@render inside()}</a>
{:else}
	<button
		type="button"
		{...rest}
		class={['type-label button', kind, { wide }]}
		{disabled}
		aria-busy={busy || undefined}
		aria-disabled={busy || undefined}
		onclick={(e) => {
			if (!busy) onclick?.(e);
		}}
	>
		{@render inside()}
	</button>
{/if}

<style>
	.button {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		min-height: 48px;
		min-width: 48px;
		padding: 10px 20px;
		border: 1.5px solid transparent;
		border-radius: 10px;
		color: var(--ink);
		text-align: center;
		text-decoration: none;
		overflow: hidden;
		cursor: pointer;
		transition: background-color 80ms linear;
	}
	.wide {
		display: flex;
		width: 100%;
	}
	.words {
		min-width: 0;
	}
	.main {
		background: var(--accent);
		color: var(--on-accent);
		--fold-fill: currentColor;
	}
	.main:active {
		background: color-mix(in srgb, var(--accent) 86%, var(--ink));
	}
	.plain,
	.danger {
		border-color: var(--edge);
	}
	.danger {
		color: var(--danger);
	}
	.quiet {
		color: var(--accent);
		padding-inline: 8px;
	}
	.plain:active,
	.danger:active,
	.quiet:active {
		background: var(--sunk);
	}
	.button:disabled {
		background: var(--sunk);
		border-color: transparent;
		color: var(--ink-2);
		cursor: default;
	}
	.quiet:disabled {
		background: none;
	}
	.pf-wait {
		position: absolute;
		inset: auto 0 0;
	}
	.on-main::after {
		background: var(--on-accent);
	}
</style>
