<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import type { Settings } from '$lib/data/model.ts';
	import { ACCENTS, Icon } from '$lib/ui/index.ts';
	import { radioKeys } from './radio.ts';

	let { value, onchange }: { value: Settings['accent']; onchange: (value: Settings['accent']) => void } = $props();
	const uid = $props.id();
</script>

<div class="accents">
	<span class="type-body" id={uid}>{t('settings.color')}</span>
	<div class="swatches" role="radiogroup" tabindex="-1" aria-labelledby={uid} onkeydown={radioKeys}>
		{#each ACCENTS as a (a.key)}
			<button
				type="button"
				role="radio"
				aria-checked={a.key === value}
				tabindex={a.key === value ? 0 : -1}
				style:--light={a.light}
				style:--dark={a.dark}
				onclick={() => a.key !== value && onchange(a.key)}
			>
				<!-- The chosen one is folded, like a saved picture. -->
				<span class="swatch">{#if a.key === value}<Icon name="check" size={20} />{/if}</span>
				<span class="type-small name">{t(`color.${a.key}`)}</span>
			</button>
		{/each}
	</div>
</div>

<style>
	.accents {
		padding-block: 12px;
		border-bottom: 1px solid var(--line);
	}
	.swatches {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(max(48px, 2.95rem), 1fr));
		gap: 8px 4px;
		margin-top: 8px;
		outline: none;
	}
	button {
		--colour: var(--light);
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		justify-items: center;
		gap: 4px;
		min-width: 48px;
		min-height: 48px;
		border-radius: 10px;
		color: var(--ink-2);
		cursor: pointer;
	}
	:global(:root[data-theme='dark']) button,
	:global(:root[data-theme='black']) button {
		--colour: var(--dark);
	}
	@media (prefers-color-scheme: dark) {
		:global(:root:not([data-theme='light'])) button {
			--colour: var(--dark);
		}
	}
	.swatch {
		position: relative;
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		border-radius: 6px;
		background: var(--colour);
		color: var(--on-accent);
	}
	.name {
		max-width: 100%;
		text-align: center;
		overflow-wrap: anywhere;
	}
	[aria-checked='true'] {
		color: var(--ink);
	}
	[aria-checked='true'] .name {
		font-weight: 650;
	}
	[aria-checked='true'] .swatch {
		clip-path: polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 0 100%);
	}
	[aria-checked='true'] .swatch::after {
		content: '';
		position: absolute;
		inset: 0 0 auto auto;
		width: 14px;
		height: 14px;
		border-bottom-left-radius: 4px;
		background: color-mix(in srgb, var(--colour) 45%, var(--ground));
	}
</style>
