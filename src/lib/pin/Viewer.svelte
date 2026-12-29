<script lang="ts">
	import { language, t } from '../i18n/index.svelte.ts';
	import { onMount, tick, untrack } from 'svelte';
	import { Capacitor, SystemBars } from '@capacitor/core';
	import type { ImageRef, ImageSet, Pin } from '../api/types.ts';
	import { canShow, mediaUrl, originalGuess } from '../api/urls.ts';
	import { library } from '../data/library.svelte.ts';
	import { settings } from '../data/settings.svelte.ts';
	import { Device } from '../native/index.ts';
	import { DEFAULT_RATIO } from '../list/layout.ts';
	import {
		chooseCollection, downloadLabel, downloadPin, IconButton, openLayer, pinName, pinSize, savedLabel, savePin, sharePin, WordButton
	} from '../ui/index.ts';
	import { hero } from '../ui/hero.svelte.ts';
	import Layers from './Layers.svelte';
	import { onlyPicture, picturesOf, stills, usable } from './merge.ts';
	import { fitInside, type Point } from './zoom.ts';
	import { GAP, zoomer } from './zoomer.svelte.ts';

	interface Props {
		pin: Pin;
		start: number;
		/** Whether a GIF moves. */
		moving: boolean;
		/** As in Stage. */
		ask?: () => void;
		/** With the picture that was on the screen last. */
		onclose: (index: number) => void;
	}
	let { pin, start, moving, ask, onclose }: Props = $props();

	/** A picture with more points than this can end the app on a weak phone. */
	const TOO_LARGE = 4096 * 4096;
	const SHOW_MS = 2000;

	const sets = $derived(picturesOf(pin).map((set) => (moving && pin.gif ? set : stills(set))));
	let area = $state.raw({ w: innerWidth, h: innerHeight });
	let measured = $state.raw<Record<number, number>>({});

	function ratioOf(i: number): number {
		const known = i === 0 ? pinSize(pin) : [...sets[i].sizes, sets[i].original].findLast((s) => s && s.w > 0 && s.h > 0);
		return known && known.w > 0 && known.h > 0 ? known.h / known.w : (measured[i] ?? DEFAULT_RATIO);
	}
	const fit = (i: number) => fitInside(ratioOf(i), area);

	const tooLarge = (set: ImageSet) => !!set.original && set.original.w * set.original.h > TOO_LARGE;
	/** The original, unless it is too much for the phone or the user wants less data. */
	function best(i: number): ImageRef | null {
		const set = sets[i];
		if (i === 0 && pin.gif && moving) return pin.gif;
		if (ask || settings.current.lessData || tooLarge(set)) return null;
		const guess = originalGuess(set);
		const ref = set.original ?? (guess ? { url: guess, w: 0, h: 0 } : null);
		// An original that is no larger than what is there already brings nothing.
		const largest = set.sizes.at(-1);
		if (!ref || !canShow(ref) || !mediaUrl(ref.url) || ref.url === largest?.url || (ref.w > 0 && ref.w <= (largest?.w ?? 0))) return null;
		return ref;
	}

	let layer: HTMLElement;
	let table: HTMLElement;
	let buttons: HTMLElement;
	let controls = $state(true);
	let hideTimer: ReturnType<typeof setTimeout> | undefined;
	let states = $state.raw<Record<number, 'loading' | 'ready' | 'failed'>>({});

	const zoom = zoomer({
		count: () => sets.length,
		start: untrack(() => start),
		fit,
		area: () => area,
		rtl: () => language.rtl,
		onclose: () => onclose(zoom.at),
		ontap() {
			clearTimeout(hideTimer);
			controls = !controls;
		}
	});

	const boxes = $derived(sets.map((_, i) => fit(i)));
	function placed(i: number): string {
		const x = (i - zoom.at) * (area.w + GAP) * (language.rtl ? -1 : 1) + zoom.shift;
		return i === zoom.at ? `translate(${x}px, ${zoom.drop}px) scale(${1 - pulled * 0.25})` : `translate(${x}px, 0)`;
	}
	const current = $derived(onlyPicture(pin, zoom.at));
	const saved = $derived(library.isSaved(pin.id));
	const note = $derived.by(() => {
		if (tooLarge(sets[zoom.at])) return t('pin.tooLarge');
		return states[zoom.at] === 'failed' ? t('pin.noOriginal') : '';
	});
	const waiting = $derived(states[zoom.at] === 'loading');
	const pulled = $derived(Math.min(1, zoom.drop / (area.h * 0.6)));

	/** `current` is then the picture that is being moved to, as the last tap asked for. */
	function withCurrent(run: (pin: Pin) => unknown) {
		zoom.settle();
		void run(current);
	}
	function close() {
		zoom.settle();
		onclose(zoom.at);
	}

	let end = () => {};
	onMount(() => {
		end = openLayer(layer, close);
		const root = document.documentElement;
		// Messages sit above the buttons at the bottom.
		root.style.setProperty('--message-floor', `${buttons.offsetHeight + 12}px`);
		if (Capacitor.isNativePlatform()) void SystemBars.hide().catch(() => {});
		void Device.setGround({ black: true }).catch(() => {});
		hideTimer = setTimeout(() => (controls = false), SHOW_MS);

		const measure = () => {
			if (!table.clientWidth) return;
			area = { w: table.clientWidth, h: table.clientHeight };
			void tick().then(() => zoom.settle());
		};
		const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
		sizes?.observe(table);

		const leave = end;
		let left = false;
		end = () => {
			if (left) return;
			left = true;
			leave();
			root.style.removeProperty('--message-floor');
			if (Capacitor.isNativePlatform()) void SystemBars.show().catch(() => {});
			void Device.setGround({ black: false }).catch(() => {});
		};
		return () => {
			clearTimeout(hideTimer);
			sizes?.disconnect();
			zoom.dispose();
			end();
		};
	});

	function point(e: PointerEvent): Point {
		const r = table.getBoundingClientRect();
		return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
	}
	function ondown(e: PointerEvent) {
		if (e.button !== 0) return;
		table.setPointerCapture?.(e.pointerId);
		zoom.down(e.pointerId, point(e), e.timeStamp);
	}

	function onkeydown(e: KeyboardEvent) {
		const zoomed = zoom.view.s > 1.01;
		const run = {
			ArrowLeft: () => (zoomed ? zoom.nudge(80, 0) : zoom.go(language.rtl ? 1 : -1)),
			ArrowRight: () => (zoomed ? zoom.nudge(-80, 0) : zoom.go(language.rtl ? -1 : 1)),
			ArrowUp: () => zoom.nudge(0, 80),
			ArrowDown: () => zoom.nudge(0, -80),
			'+': () => zoom.zoomBy(1.6),
			'=': () => zoom.zoomBy(1.6),
			'-': () => zoom.zoomBy(1 / 1.6)
		}[e.key];
		if (!run) return;
		e.preventDefault();
		run();
	}

	function onfocusin(e: FocusEvent) {
		// Someone who moves through the buttons must see them; they then stay.
		if (e.target === layer) return;
		clearTimeout(hideTimer);
		controls = true;
	}
	const keep = () => clearTimeout(hideTimer);
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
	class="viewer"
	bind:this={layer}
	role="dialog"
	aria-modal="true"
	aria-label={t('pin.fullScreenLabel')}
	tabindex="-1"
	{onkeydown}
	{onfocusin}
>
	<div class="black" style:opacity={1 - pulled * 0.75}></div>

	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="space"
		bind:this={table}
		onpointerdown={ondown}
		onpointermove={(e) => zoom.move(e.pointerId, point(e), e.timeStamp)}
		onpointerup={(e) => zoom.up(e.pointerId, e.timeStamp)}
		onpointercancel={(e) => zoom.cancel(e.pointerId, e.timeStamp)}
		oncontextmenu={(e) => e.preventDefault()}
	>
		{#each sets as set, i (i)}
			{#if Math.abs(i - zoom.at) <= 1}
				<div
					class="place"
					data-here={i === zoom.at || undefined}
					aria-hidden={i !== zoom.at}
					style:transform={placed(i)}
				>
					<div
						class={['picture', { moving: zoom.moving }]}
						style:width="{boxes[i].w}px"
						style:height="{boxes[i].h}px"
						style:view-transition-name={i === zoom.at ? hero.name(pin.id) : undefined}
						style:transform={i === zoom.at ? `translate(${zoom.view.x}px, ${zoom.view.y}px) scale(${zoom.view.s})` : undefined}
					>
						{#if usable(set) || pin.gif}
							<Layers
								{set}
								width={boxes[i].w}
								alt={sets.length > 1 ? t('pin.pictureOf', { name: pinName(pin), number: i + 1, total: sets.length }) : pinName(pin)}
								color={pin.color}
								{ask}
								better={best(i)}
								onsize={(w, h) => {
									if (measured[i] === undefined) measured = { ...measured, [i]: h / w };
								}}
								onbetter={(state) => (states = { ...states, [i]: state })}
							/>
						{:else}
							<p class="gone">{t('pin.missing')}</p>
						{/if}
					</div>
				</div>
			{/if}
		{/each}
	</div>

	{#if waiting}<span class="pf-wait progress"></span>{/if}

	<div class={['controls', { off: !controls || pulled > 0 }]} onpointerdowncapture={keep}>
		<div class="top">
			<IconButton name="close" label={t('all.close')} over onclick={close} />
			{#if sets.length > 1}<p class="count type-tiny" role="status">{t('pin.position', { number: zoom.at + 1, total: sets.length })}</p>{/if}
			<div class="spoken">
				<button type="button" class="type-label" onclick={() => zoom.zoomBy(1.6)}>{t('pin.zoomIn')}</button>
				<button type="button" class="type-label" onclick={() => zoom.zoomBy(1 / 1.6)}>{t('pin.zoomOut')}</button>
			</div>
		</div>
		{#if note}<p class="note type-small" role="status">{note}</p>{/if}
		{#if sets.length > 1}
			<div class="bottom">
				<span class="turn"><IconButton name="next" label={t('pin.previous')} over disabled={zoom.at === 0} onclick={() => zoom.go(-1)} /></span>
				<IconButton name="next" label={t('pin.next')} over disabled={zoom.at === sets.length - 1} onclick={() => zoom.go(1)} />
			</div>
		{/if}
		<div class="bottom" bind:this={buttons}>
			<WordButton
				kind="over"
				icon={saved ? 'saved' : 'save'}
				word={t(saved ? 'pin.saved' : 'pin.save')}
				label={saved ? savedLabel(pin) : undefined}
				onclick={() => (saved ? chooseCollection(pin) : void savePin(pin))}
			/>
			<WordButton kind="over" icon="download" word={t('pin.download')} label={downloadLabel(current)} onclick={() => withCurrent(downloadPin)} />
			<WordButton kind="over" icon="share" word={t('pin.share')} onclick={() => withCurrent(sharePin)} />
		</div>
	</div>
</div>

<style>
	.viewer {
		position: fixed;
		inset: 0;
		/* The same layer as the sheets: a sheet opened from here comes later in the page and lies above. */
		z-index: var(--layer-sheet);
		overflow: hidden;
		outline: none;
		color: #fff;
		--accent: var(--accent-dark);
		--wait: #2e2624;
	}
	.black {
		position: absolute;
		inset: 0;
		background: #000;
	}
	.space {
		position: absolute;
		inset: 0;
		touch-action: none;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
	}
	.place {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
	}
	.picture {
		flex: none;
	}
	/* Only while moving: without it the browser draws the picture again, sharp, at the new size. */
	.moving {
		will-change: transform;
	}
	.gone {
		text-align: center;
	}
	.progress {
		position: absolute;
		inset: var(--safe-top) 0 auto;
	}
	.controls {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		padding: calc(8px + var(--safe-top)) calc(8px + var(--safe-right)) calc(12px + var(--safe-bottom)) calc(8px + var(--safe-left));
		pointer-events: none;
		transition: opacity 140ms linear;
	}
	.controls :global(:is(button, a)) {
		pointer-events: auto;
	}
	/* Still there for a screen reader, which cannot be told apart from a finger. */
	.off {
		opacity: 0;
	}
	.off :global(:is(button, a)) {
		pointer-events: none;
	}
	.top,
	.bottom {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.top {
		margin-bottom: auto;
	}
	.bottom {
		flex-wrap: wrap;
		justify-content: center;
		margin-top: 8px;
	}
	.turn {
		transform: rotate(180deg);
	}
	.count,
	.note {
		padding: 5px 9px;
		border-radius: 4px;
		background: var(--scrim);
		font-variant-numeric: tabular-nums;
	}
	.count {
		white-space: nowrap;
	}
	.note {
		align-self: center;
		margin-bottom: 12px;
		padding: 8px 12px;
		border-radius: 10px;
		text-align: center;
	}
	.spoken {
		position: absolute;
		inset-inline-end: calc(8px + var(--safe-end));
		top: calc(8px + var(--safe-top));
		display: grid;
		gap: 8px;
	}
	.spoken button {
		min-width: 48px;
		min-height: 48px;
		padding-inline: 12px;
		border-radius: 10px;
		background: var(--scrim);
	}
	/* Fingers have pinching and double taps. A keyboard or a screen reader reaches these. */
	.spoken button:not(:focus-visible) {
		opacity: 0;
		pointer-events: none;
	}
	.spoken button:focus-visible {
		outline-color: #fff;
	}
	@media (prefers-reduced-motion: reduce) {
		.controls {
			transition: none;
		}
	}
</style>
