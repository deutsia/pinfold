<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import type { Pin } from '../api/types.ts';
	import { library } from '../data/library.svelte.ts';
	import { health } from '../instance-health.svelte.ts';
	import { hero } from './hero.svelte.ts';
	import Icon from './Icon.svelte';
	import { longPress } from './long-press.ts';
	import Picture from './Picture.svelte';
	import { learnSize, pinLabel, pinMark, pinName } from './pin-info.ts';
	import Retry from './Retry.svelte';

	interface Props {
		pin: Pin;
		onopen: (pin: Pin) => void;
		onmenu: (pin: Pin) => void;
		/** Width in dp. */
		width?: number;
		href?: string;
		/** Set while choosing several pictures; a tap then changes the choice. */
		selected?: boolean | null;
		/** The folded corner of a saved picture. False where every picture is saved. */
		folds?: boolean;
		onselect?: (pin: Pin) => void;
	}
	let { pin, onopen, onmenu, width, href = `/pin/${encodeURIComponent(pin.id)}`, selected = null, folds = true, onselect }: Props = $props();

	const saved = $derived(library.isSaved(pin.id));
	const label = $derived(pinLabel(pin, saved));
	const mark = $derived(pinMark(pin));
	let failed = $state(false);
	let picture: ReturnType<typeof Picture>;
</script>

<div class={['tile', { saved: folds && saved, selected }]} data-pin={pin.id}>
	<div class="face" style:view-transition-name={hero.name(pin.id)}>
		<Picture
			bind:this={picture}
			bind:failed
			set={pin.image}
			color={pin.color}
			{width}
			quiet
			onsize={(w, h) => learnSize(pin, w, h)}
		/>
		{#if mark}<span class="mark type-tiny" aria-hidden="true">{mark}</span>{/if}
		<span class="flap"></span>
	</div>
	{#if selected !== null}
		<button type="button" class="cover" role="checkbox" aria-checked={selected} aria-label={label} onclick={() => onselect?.(pin)}></button>
		<span class={['choice', { on: selected }]}>{#if selected}<Icon name="check" size={18} />{/if}</span>
	{:else}
		<a
			{href}
			class="cover"
			aria-label={label}
			draggable="false"
			data-sveltekit-preload-data="off"
			{@attach longPress(() => onmenu(pin))}
			onclick={(e) => {
				if (e.defaultPrevented) return;
				e.preventDefault();
				onopen(pin);
			}}
		></a>
		<button type="button" class="actions" aria-label={t('pin.actionsFor', { name: pinName(pin) })} aria-haspopup="dialog" onclick={() => onmenu(pin)}>
			<Icon name="more" />
		</button>
		{#if failed && !health.failing}<div class="retry"><Retry onclick={() => picture.retry()} /></div>{/if}
	{/if}
</div>

<style>
	.tile {
		position: relative;
		width: 100%;
		height: 100%;
		border-radius: 6px;
		--fold: 26px;
	}
	/* The corner is cut from the picture and the flap lies where it was folded to. It is the app's sign, so it is the same
	   corner in every language, as in the icons. */
	.face {
		position: absolute;
		inset: 0;
		border-radius: 6px;
		overflow: hidden;
		clip-path: polygon(0 0, 100% 0, 100% 0, 100% 100%, 0 100%);
		transition: clip-path 220ms var(--ease-out);
	}
	.saved .face {
		clip-path: polygon(0 0, calc(100% - var(--fold)) 0, 100% var(--fold), 100% 100%, 0 100%);
	}
	.flap {
		position: absolute;
		top: 0;
		right: 0;
		width: var(--fold);
		height: var(--fold);
		background: var(--accent);
		border-radius: 0 0 0 4px;
		transform: scale(0);
		transform-origin: top right;
		transition: transform 220ms var(--ease-out);
	}
	.saved .flap {
		transform: none;
	}
	:global([data-motion='reduced']) :is(.face, .flap) {
		transition: none;
	}
	@media (prefers-reduced-motion: reduce) {
		.face,
		.flap {
			transition: none;
		}
	}
	.mark {
		position: absolute;
		inset-inline-start: 8px;
		bottom: 8px;
		padding: 3px 7px;
		border-radius: 4px;
		background: var(--scrim);
		color: #fff;
		font-variant-numeric: tabular-nums;
	}
	/* With a keyboard the page scrolls only as far as it must. What stays at the top and bottom then covers none of these. */
	.cover,
	.actions {
		scroll-margin-block: calc(var(--head, calc(64px + var(--safe-top))) + var(--heading, 0px))
			max(var(--message-floor, var(--bar-height)), var(--safe-bottom));
	}
	.cover {
		position: absolute;
		inset: 0;
		display: block;
		border-radius: 6px;
		cursor: pointer;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
		touch-action: manipulation;
		transition: background-color 80ms linear;
	}
	.cover:active {
		background: rgb(15 11 11 / 0.16);
	}
	.retry {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}
	.retry :global(button) {
		pointer-events: auto;
	}
	/* For screen readers and keyboards. Fingers use the long press. */
	.actions {
		position: absolute;
		inset-inline-end: 4px;
		bottom: 4px;
		display: grid;
		place-items: center;
		width: 48px;
		height: 48px;
		border-radius: 10px;
		background: var(--raised);
		color: var(--ink);
		opacity: 0;
		pointer-events: none;
	}
	.actions:focus-visible {
		opacity: 1;
		pointer-events: auto;
	}
	.choice {
		position: absolute;
		/* Never on the folded corner. */
		left: 8px;
		top: 8px;
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border: 2px solid #fff;
		border-radius: 6px;
		background: var(--scrim);
		color: var(--on-accent);
		pointer-events: none;
	}
	.on {
		background: var(--accent);
		border-color: var(--on-accent);
	}
	.selected .cover {
		outline: 3px solid var(--accent);
		outline-offset: -3px;
	}
</style>
