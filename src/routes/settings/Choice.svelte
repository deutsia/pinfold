<script lang="ts" generics="T extends string">
	import { radioKeys } from './radio.ts';

	/** One of a few words. The chosen one is underlined, as in the rows of tabs. */
	interface Props {
		label: string;
		sub?: string | null;
		options: readonly { value: T; label: string }[];
		value: T;
		/** The words show `value`, so they only move when the choice was really stored. */
		onchange: (value: T) => void;
		/** The label is only for screen readers. */
		quietLabel?: boolean;
	}
	let { label, sub, options, value, onchange, quietLabel = false }: Props = $props();
	const uid = $props.id();
	const known = $derived(options.some((o) => o.value === value));
</script>

<div class="choice">
	<div class={{ 'only-spoken': quietLabel }}>
		<span class="type-body" id="{uid}-label">{label}</span>
		{#if sub}<span class="type-small sub" id="{uid}-sub">{sub}</span>{/if}
	</div>
	<div
		class="words"
		role="radiogroup"
		tabindex="-1"
		aria-labelledby="{uid}-label"
		aria-describedby={sub ? `${uid}-sub` : undefined}
		onkeydown={radioKeys}
	>
		{#each options as o, i (o.value)}
			<button
				type="button"
				role="radio"
				class="type-body"
				aria-checked={o.value === value}
				tabindex={o.value === value || (!known && i === 0) ? 0 : -1}
				onclick={() => o.value !== value && onchange(o.value)}
			>
				<span>{o.label}</span>
			</button>
		{/each}
	</div>
</div>

<style>
	.choice {
		padding-top: 12px;
		border-bottom: 1px solid var(--line);
	}
	.choice:has(> .only-spoken) {
		padding-top: 0;
	}
	.sub {
		display: block;
		color: var(--ink-2);
	}
	.words {
		display: flex;
		flex-wrap: wrap;
		margin-inline: -10px;
		padding-bottom: 4px;
		outline: none;
	}
	button {
		display: flex;
		align-items: center;
		min-width: 48px;
		min-height: 48px;
		padding: 4px 10px;
		color: var(--ink-2);
		font-weight: 550;
		cursor: pointer;
	}
	button:focus-visible {
		outline-offset: -4px;
		border-radius: 10px;
	}
	button:active {
		color: var(--ink);
	}
	button span {
		position: relative;
		padding-block: 4px;
	}
	button span::after {
		content: '';
		position: absolute;
		inset: auto 0 0;
		height: 2px;
		border-radius: 2px;
		background: var(--accent);
		opacity: 0;
	}
	[aria-checked='true'] {
		color: var(--ink);
	}
	[aria-checked='true'] span::after {
		opacity: 1;
	}
</style>
