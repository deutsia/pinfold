<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import { onMount, untrack } from 'svelte';
	import type { ImageSet, Pin } from '../api/types.ts';
	import { pickImage } from '../api/urls.ts';
	import { settings } from '../data/settings.svelte.ts';
	import { DEFAULT_RATIO } from '../list/layout.ts';
	import { Router } from '../native/index.ts';
	import { askTurnOff, Button, clock, Icon, IconButton, learnSize, pinName, pinSize, reducedMotion } from '../ui/index.ts';
	import { hero } from '../ui/hero.svelte.ts';
	import Layers from './Layers.svelte';
	import { picturesOf, stills, usable } from './merge.ts';
	import { playVideo, type PlayProblem } from './play.ts';
	import { fitInside } from './zoom.ts';

	interface Props {
		pin: Pin;
		/** The picture on the screen, from 0. */
		index: number;
		/** Whether a GIF moves. */
		moving: boolean;
		onopen: () => void;
		/** False while the full-screen view has the picture. */
		held?: boolean;
		/** Only copies on the phone may be shown until the user taps, which calls this. A GIF that is started was tapped. */
		ask?: () => void;
	}
	let { pin, index = $bindable(), moving = $bindable(), onopen, held = true, ask }: Props = $props();

	// Not window.innerWidth: while the phone is turned a WebView can still give the old size there, and nothing follows.
	let stage: HTMLElement;
	let width = $state(document.documentElement.clientWidth || 360);
	/** What the style below leaves of the wanted height. */
	let room = $state(Infinity);
	onMount(() => {
		const measure = () => {
			width = stage.clientWidth || width;
			room = stage.clientHeight || room;
		};
		measure();
		if (typeof ResizeObserver === 'undefined') return;
		const sizes = new ResizeObserver(measure);
		sizes.observe(stage);
		return () => sizes.disconnect();
	});
	const alt = $derived(pinName(pin));

	// Better data arrives while the picture is on the screen; the one that is shown does not change for it.
	let cover = $state.raw<ImageSet>(untrack(() => pin.image));
	$effect(() => {
		if (!usable(untrack(() => cover)) && usable(pin.image)) cover = pin.image;
	});
	const sets = $derived(picturesOf(pin).map((set, i) => stills(i === 0 ? cover : set)));

	let measured = $state.raw<Record<number, number>>({});
	function ratioOf(i: number): number {
		const known = i === 0 ? pinSize(pin) : (sets[i].sizes.findLast((s) => s.w > 0 && s.h > 0) ?? { w: 0, h: 0 });
		return known.w > 0 && known.h > 0 ? known.h / known.w : (measured[i] ?? DEFAULT_RATIO);
	}
	function learn(i: number, w: number, h: number) {
		if (i === 0) learnSize(pin, w, h);
		if (measured[i] === undefined) measured = { ...measured, [i]: h / w };
	}

	const missing = $derived(sets.length === 1 && !usable(sets[0]) && !pin.gif);
	/** As wide as the screen. The style cuts it, so that the buttons below stay on the screen. */
	const height = $derived(missing ? 220 : Math.round(Math.max(160, width * ratioOf(0))));

	const boxes = $derived(sets.map((_, i) => fitInside(ratioOf(i), { w: width, h: Math.min(height, room) })));

	let row = $state<HTMLElement>();
	/** Where a smooth scroll is going, until it is there or a finger scrolls. What it passes on the way does not count. */
	let target: number | null = null;
	let late: ReturnType<typeof setTimeout> | undefined;
	onMount(() => () => clearTimeout(late));
	function onscroll() {
		if (!row) return;
		const now = Math.round(Math.abs(row.scrollLeft) / (row.clientWidth || 1));
		if (target !== null && now !== target) return;
		target = null;
		index = Math.min(sets.length - 1, Math.max(0, now));
	}
	function arrive() {
		target = null;
		onscroll();
	}
	export function show(i: number, smooth = false) {
		const place = row?.children[i] as HTMLElement | undefined;
		if (!row || !place) return;
		const slides = smooth && !reducedMotion();
		target = slides ? i : null;
		clearTimeout(late);
		// Something else can end it on the way, such as turning the phone.
		if (slides) late = setTimeout(arrive, 1000);
		row.scrollTo?.({ left: place.offsetLeft, behavior: slides ? 'smooth' : 'instant' });
		index = i;
	}

	// The neighbours are fetched ahead, so that a swipe does not end on a blank.
	const asked = new Set<string>();
	$effect(() => {
		if (ask) return;
		const urls = [index - 1, index + 1].flatMap((i) => {
			const set = sets[i];
			if (!set || !usable(set)) return [];
			const { url } = pickImage(set, width, globalThis.devicePixelRatio || 1, 'detail', settings.current.lessData);
			return asked.has(url) ? [] : [url];
		});
		if (urls.length === 0) return;
		for (const u of urls) asked.add(u);
		Router.prefetch({ urls }).catch(() => {});
	});

	let opening = $state(false);
	let problem = $state.raw<PlayProblem | null>(null);
	async function play() {
		if (opening) return;
		opening = true;
		problem = null;
		problem = await playVideo(pin);
		opening = false;
	}
</script>

<div bind:this={stage} class={['stage', { missing }]} style:--height="{height}px">
	{#if missing}
		<p class="type-small">{t('pin.missing')}</p>
	{:else}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="row" bind:this={row} {onscroll} onpointercancel={() => (target = null)}>
			{#each sets as set, i (i)}
				<div class="place">
					<div class="picture" style:width="{boxes[i].w}px" style:height="{boxes[i].h}px" style:view-transition-name={held && i === index ? hero.name(pin.id) : undefined}>
						<Layers
							{set}
							width={boxes[i].w}
							alt={sets.length > 1 ? t('pin.pictureOf', { name: alt, number: i + 1, total: sets.length }) : alt}
							color={pin.color}
							{ask}
							better={i === 0 && pin.gif && moving ? pin.gif : undefined}
							onsize={(w, h) => learn(i, w, h)}
						/>
					</div>
					{#if pin.video}
						<button type="button" class="open" aria-label={t('pin.playVideo')} tabindex="-1" aria-hidden="true" onclick={play}></button>
					{:else}
						<button type="button" class="open" aria-label={t('pin.fullScreen')} onclick={onopen}></button>
					{/if}
				</div>
			{/each}
		</div>

		{#if pin.video}
			{#if problem}
				<div class="problem" role="alert">
					<p>{problem.text}</p>
					<div>
						{#if problem.remedy === 'retry'}
							<Button kind="main" onclick={play}>{t('all.tryAgain')}</Button>
						{:else if problem.remedy === 'off'}
							<Button onclick={() => askTurnOff(play)}>{t('instance.turnOff')}</Button>
						{:else}
							<Button href="/settings/instance">{t('fail.choose')}</Button>
						{/if}
					</div>
				</div>
			{:else}
				<button type="button" class={['play', { opening }]} aria-label={t('pin.playVideo')} aria-busy={opening || undefined} onclick={play}>
					<span><Icon name="play" size={30} /></span>
				</button>
				<span class="mark type-tiny">{pin.video.durationMs > 0 ? clock(pin.video.durationMs) : t('pin.video')}</span>
			{/if}
		{:else if sets.length > 1}
			<p class="mark type-tiny" role="status">{t('pin.position', { number: index + 1, total: sets.length })}</p>
			<div class="steps">
				<span class="turn"><IconButton name="next" label={t('pin.previous')} over disabled={index === 0} onclick={() => show(index - 1, true)} /></span>
				<IconButton name="next" label={t('pin.next')} over disabled={index === sets.length - 1} onclick={() => show(index + 1, true)} />
			</div>
		{:else if pin.gif}
			<span class="mark type-tiny">{t('pin.gif')}</span>
			<div class="steps">
				<IconButton
					name={moving ? 'pause' : 'play'}
					label={t(moving ? 'pin.stopMoving' : 'pin.startMoving')}
					over
					onclick={() => (moving = !moving)}
				/>
			</div>
		{/if}
	{/if}
</div>

<style>
	.stage {
		position: relative;
		height: max(160px, min(var(--height), 100dvh - var(--bar-height) - 4.75rem));
		overflow: hidden;
	}
	.missing {
		display: grid;
		place-items: center;
		padding-top: var(--safe-top);
		background: var(--sunk);
		color: var(--ink-2);
	}
	.row {
		display: flex;
		height: 100%;
		overflow-x: auto;
		overflow-y: hidden;
		overscroll-behavior-x: contain;
		scroll-snap-type: x mandatory;
		scrollbar-width: none;
	}
	.row::-webkit-scrollbar {
		display: none;
	}
	.place {
		position: relative;
		flex: none;
		width: 100%;
		height: 100%;
		display: grid;
		place-items: center;
		scroll-snap-align: start;
		scroll-snap-stop: always;
	}
	.open {
		position: absolute;
		inset: 0;
		z-index: 1;
		cursor: pointer;
		touch-action: manipulation;
	}
	.open:focus-visible {
		outline: 3px solid #fff;
		outline-offset: -6px;
		box-shadow: inset 0 0 0 3px #0f0b0b;
	}
	.mark {
		position: absolute;
		inset-inline-start: calc(12px + var(--safe-start));
		bottom: 12px;
		z-index: 2;
		padding: 5px 9px;
		border-radius: 4px;
		background: var(--scrim);
		color: #fff;
		font-variant-numeric: tabular-nums;
		pointer-events: none;
	}
	.steps {
		position: absolute;
		inset-inline-end: calc(8px + var(--safe-end));
		bottom: 8px;
		z-index: 2;
		display: flex;
		gap: 8px;
	}
	.turn {
		transform: rotate(180deg);
	}
	.play {
		position: absolute;
		inset: 0;
		z-index: 2;
		margin: auto;
		width: 72px;
		height: 72px;
		padding: 4px;
		border-radius: 50%;
		color: #fff;
		cursor: pointer;
	}
	.play span {
		position: relative;
		display: grid;
		place-items: center;
		height: 100%;
		border-radius: 50%;
		background: var(--scrim);
	}
	.play:active span {
		background: #0f0b0b;
	}
	.play:focus-visible {
		outline: 3px solid #fff;
		outline-offset: -1px;
	}
	/* A thin ring, only when opening takes noticeable time. */
	.opening span::after {
		content: '';
		position: absolute;
		inset: 0;
		border: 2px solid transparent;
		border-top-color: #fff;
		border-radius: 50%;
		opacity: 0;
		animation:
			appear 1ms 300ms forwards,
			turn 900ms linear infinite;
	}
	@keyframes appear {
		to {
			opacity: 1;
		}
	}
	@keyframes turn {
		to {
			transform: rotate(360deg);
		}
	}
	:global([data-motion='reduced']) .opening span::after {
		animation: appear 1ms 300ms forwards;
		border-color: #fff;
	}
	@media (prefers-reduced-motion: reduce) {
		.opening span::after {
			animation: appear 1ms 300ms forwards;
			border-color: #fff;
		}
	}
	.problem {
		position: absolute;
		inset: auto 16px 16px;
		z-index: 2;
		max-width: 30rem;
		margin-inline: auto;
		padding: 16px;
		border-radius: 10px;
		background: var(--raised);
		color: var(--ink);
	}
	.problem div {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 12px;
	}
</style>
