<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import { untrack } from 'svelte';
	import type { ImageSet } from '../api/types.ts';
	import { canShow, NO_COLOR, originalGuess, pickImage, type ImageUse } from '../api/urls.ts';
	import { settings } from '../data/settings.svelte.ts';
	import { health } from '../instance-health.svelte.ts';
	import { markSeen, seenBefore, takeTurn, watchNear } from './image-queue.ts';
	import { pictureTrouble } from './picture-trouble.svelte.ts';
	import { copyOnly, shownUrl } from './renewed.svelte.ts';
	import Retry from './Retry.svelte';

	interface Props {
		set: ImageSet;
		use?: ImageUse;
		/** Empty when a link or button around the picture already has the name. */
		alt?: string;
		color?: string;
		/** height / width. Without it the picture fills its parent. */
		ratio?: number;
		/** Width in dp, when the caller knows it. */
		width?: number;
		/** A failure leaves only the colour. For small pictures, and for callers that draw the retry themselves. */
		quiet?: boolean;
		failed?: boolean;
		/** Only the copy on the phone may be shown, and nobody is asked for this picture. */
		own?: boolean;
		/** The real size of the file, once it has loaded. */
		onsize?: (w: number, h: number) => void;
	}
	let {
		set, use = 'tile', alt = '', color = 'var(--sunk)', ratio, width, quiet = false,
		failed = $bindable(false), own = false, onsize
	}: Props = $props();

	const WAIT_MS = [0, 800, 2500];

	let node: HTMLElement;
	let near = $state(false);
	let round = $state(0);
	let src = $state<string | null>(null);
	let shown = $state(false);
	let fade = $state(false);
	let settle: ((ok: boolean) => void) | null = null;
	/** When this round of tries began. */
	let wanted = 0;

	export function retry() {
		round++;
	}

	/** One address per try: the chosen size twice, then another size if there is one. */
	function addresses(cssWidth: number): string[] {
		const less = settings.current.lessData;
		const first = pickImage(set, cssWidth, window.devicePixelRatio || 1, use, less);
		const guess = use === 'full' && !less && !set.original ? originalGuess(set) : null;
		const chosen = shownUrl(guess ?? first?.url ?? '');
		const other = set.sizes.findLast((s) => s.url !== first?.url && canShow(s))?.url;
		const last = shownUrl(guess ? first.url : (other ?? '')) || chosen;
		// There is one copy for all sizes, and it does not come later.
		if (own) return chosen ? [chosen] : [];
		return chosen ? [chosen, guess ? last : chosen, last] : [];
	}
	const possible = $derived(set.sizes.some((s) => shownUrl(s.url) !== ''));
	const identity = $derived(set.sizes.map((s) => shownUrl(s.url)).join(' ') + (set.original?.url ?? ''));

	/** Without a colour of its own it is as pale as everything else that loads. */
	const pale = $derived(color === NO_COLOR);
	const waiting = $derived(pale && near && possible && !shown && !failed);

	$effect(() => watchNear(node, (now) => (near = now)));

	$effect(() => {
		void identity;
		void use;
		void round;
		src = null;
		shown = false;
		failed = false;
	});

	$effect(() => {
		void identity;
		void round;
		if (!near || !possible || untrack(() => shown || failed)) return;
		const urls = addresses(width ?? node.clientWidth);
		wanted = performance.now();
		let attempt = 0;
		let release: (() => void) | undefined;
		const copy = own;
		const end = copy ? () => {} : untrack(health.loading);
		let timer: ReturnType<typeof setTimeout>;

		const go = () => {
			release = takeTurn(node, () => {
				fade = !seenBefore(urls[attempt]);
				src = copy ? copyOnly(urls[attempt]) : urls[attempt];
			});
		};
		settle = (ok) => {
			release?.();
			if (!copy && (ok || attempt === 0)) pictureTrouble.report(ok);
			if (ok) {
				markSeen(urls[attempt]);
				end(true);
				shown = true;
				settle = null;
				return;
			}
			src = null;
			attempt++;
			if (attempt < urls.length) timer = setTimeout(go, WAIT_MS[attempt]);
			else {
				end(false);
				failed = true;
				settle = null;
			}
		};
		go();
		return () => {
			clearTimeout(timer);
			release?.();
			end(false);
			// A finished picture stays; one that was still loading is dropped.
			if (settle) {
				settle = null;
				src = null;
			}
		};
	});

	$effect(() => {
		if (failed && !own) return untrack(() => health.gaveUp(identity, wanted, retry));
	});

	let restricted = untrack(() => own);
	$effect(() => {
		if (restricted && !own && untrack(() => failed)) retry();
		restricted = own;
	});

	/** An <img> that was taken away goes on loading, and its late event must not count for the one after it. */
	const current = (e: Event) => (e.currentTarget as HTMLImageElement).isConnected;

	function onload(e: Event) {
		if (!current(e)) return;
		const img = e.currentTarget as HTMLImageElement;
		if (img.naturalWidth === 0) return settle?.(false);
		onsize?.(img.naturalWidth, img.naturalHeight);
		settle?.(true);
	}
</script>

<svelte:window
	ononline={() => {
		if (failed && !own) retry();
	}}
/>

<div class={['picture', { fill: !ratio, 'pf-pulse': waiting }]} bind:this={node} style:background-color={pale ? 'var(--wait, var(--sunk))' : color} style:aspect-ratio={ratio ? `1 / ${ratio}` : undefined}>
	{#if src}
		<img {src} {alt} draggable="false" decoding="async" class={{ shown, fade }} {onload} onerror={(e) => current(e) && settle?.(false)} />
	{:else if alt}
		<span class="only-spoken" role="img" aria-label={alt}></span>
	{/if}
	{#if !quiet && !possible}
		<span class="missing type-tiny">{t('pin.missing')}</span>
	{:else if !quiet && failed}
		<Retry onclick={retry} />
	{/if}
</div>

<style>
	.picture {
		position: relative;
		overflow: hidden;
		width: 100%;
	}
	.fill {
		height: 100%;
	}
	img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		max-width: none;
		object-fit: cover;
		/* Long pictures are cut at the bottom. */
		object-position: top;
		opacity: 0;
		-webkit-user-drag: none;
	}
	.shown {
		opacity: 1;
	}
	.shown.fade {
		transition: opacity 140ms linear;
	}
	.missing {
		position: absolute;
		inset: 50% auto auto 50%;
		transform: translate(-50%, -50%);
		padding: 4px 8px;
		border-radius: 4px;
		background: var(--raised);
		color: var(--ink);
		text-align: center;
	}
</style>
