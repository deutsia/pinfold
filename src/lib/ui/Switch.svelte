<script lang="ts">
	interface Props {
		label: string;
		sub?: string | null;
		checked: boolean;
		disabled?: boolean;
		/** The switch shows `checked`, so it only moves when the setting was really stored. */
		onchange: (checked: boolean) => void;
	}
	let { label, sub, checked, disabled = false, onchange }: Props = $props();
	const uid = $props.id();
</script>

<button
	type="button"
	role="switch"
	class={['row', { two: sub }]}
	aria-checked={checked}
	aria-labelledby="{uid}-label"
	aria-describedby={sub ? `${uid}-sub` : undefined}
	{disabled}
	onclick={() => onchange(!checked)}
>
	<span class="text">
		<span class="type-body" id="{uid}-label">{label}</span>
		{#if sub}<span class="type-small sub" id="{uid}-sub">{sub}</span>{/if}
	</span>
	<span class="track"><span class="knob"></span></span>
</button>

<style>
	.row {
		display: flex;
		align-items: center;
		gap: 16px;
		width: calc(100% + 32px);
		min-height: 56px;
		margin-inline: -16px;
		padding: 8px 16px;
		text-align: start;
		cursor: pointer;
		background: linear-gradient(var(--line), var(--line)) no-repeat bottom / calc(100% - 32px) 1px;
		transition: background-color 80ms linear;
	}
	.two {
		min-height: 64px;
	}
	.row:active:enabled {
		background-color: var(--sunk);
	}
	.row:focus-visible {
		outline-offset: -4px;
		border-radius: 10px;
	}
	.row:disabled {
		cursor: default;
	}
	.row:disabled .track {
		opacity: 0.5;
	}
	.text {
		flex: 1;
		min-width: 0;
	}
	.text span {
		display: block;
	}
	.sub {
		color: var(--ink-2);
	}
	.track {
		flex: none;
		display: block;
		width: 46px;
		height: 28px;
		padding: 4.5px;
		border: 1.5px solid var(--edge);
		border-radius: 14px;
	}
	.knob {
		display: block;
		width: 16px;
		height: 16px;
		border-radius: 50%;
		background: var(--ink-2);
		transition: transform 120ms var(--ease-out);
	}
	[aria-checked='true'] .track {
		background: var(--accent);
		border-color: var(--accent);
	}
	[aria-checked='true'] .knob {
		background: var(--on-accent);
		transform: translateX(18px);
	}
	:global([dir='rtl']) [aria-checked='true'] .knob {
		transform: translateX(-18px);
	}
	:global([data-motion='reduced']) .knob {
		transition: none;
	}
	@media (prefers-reduced-motion: reduce) {
		.knob {
			transition: none;
		}
	}
</style>
