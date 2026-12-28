<script lang="ts">
	import { pieces, t } from '$lib/i18n/index.svelte.ts';
	import type { Settings } from '$lib/data/model.ts';
	import { ACCENTS, Icon } from '$lib/ui/index.ts';
	import { radioKeys } from './radio.ts';

	let { value, onchange }: { value: Settings['accent']; onchange: (value: Settings['accent']) => void } = $props();
	const uid = $props.id();
</script>

<div class="accents">
	<!-- The six names would not fit under the colors, so only the chosen one is written out. -->
	<span class="type-body" aria-hidden="true">{#each pieces('settings.colorIs') as piece, i (i)}{#if piece.place}<span class="name">{t(`color.${value}`)}</span>{:else}{piece.text}{/if}{/each}</span>
	<span class="only-spoken" id={uid}>{t('settings.color')}</span>
	<div class="swatches" role="radiogroup" tabindex="-1" aria-labelledby={uid} onkeydown={radioKeys}>
		{#each ACCENTS as a (a.key)}
			<button
				type="button"
				role="radio"
				aria-checked={a.key === value}
				aria-label={t(`color.${a.key}`)}
				tabindex={a.key === value ? 0 : -1}
				style:--light={a.light}
				style:--dark={a.dark}
				onclick={() => a.key !== value && onchange(a.key)}
			>
				<!-- The chosen one is folded, like a saved picture. -->
				<span class="swatch">{#if a.key === value}<Icon name="check" size={20} />{/if}</span>
			</button>
		{/each}
	</div>
</div>

<style>
	.accents {
		padding-block: 12px;
	}
	.swatches {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin: 6px -2px 0;
		outline: none;
	}
	button {
		--colour: var(--light);
		display: grid;
		place-items: center;
		width: 48px;
		height: 48px;
		border-radius: 10px;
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
		color: var(--ink-2);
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
