<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import { untrack } from 'svelte';
	import type { ImageRef, ImageSet } from '../api/types.ts';
	import { pickImage } from '../api/urls.ts';
	import { settings } from '../data/settings.svelte.ts';
	import { seenBefore } from '../ui/image-queue.ts';
	import { Picture } from '../ui/index.ts';
	import { shownUrl } from '../ui/renewed.svelte.ts';
	import Retry from '../ui/Retry.svelte';
	import { usable } from './merge.ts';

	/** A picture that was already on the screen in another size stays under the better one, also when that one fails. */
	interface Props {
		set: ImageSet;
		/** Width in dp. */
		width: number;
		alt?: string;
		color: string;
		/** What to put on top. Default: the size that suits the width. Null: nothing. */
		better?: ImageRef | null;
		/** Only a copy on the phone may be shown until the user taps, which calls this. Not for `better`. */
		ask?: () => void;
		/** The real size of whatever loaded. */
		onsize?: (w: number, h: number) => void;
		/** State of the upper picture. */
		onbetter?: (state: 'loading' | 'ready' | 'failed') => void;
	}
	let { set, width, alt = '', color, better, ask, onsize, onbetter }: Props = $props();

	const only = (ref: ImageRef): ImageSet => ({ sizes: [ref], original: null });
	const seen = (ref: ImageRef) => ref.url !== '' && seenBefore(shownUrl(ref.url));

	const identity = $derived(set.sizes.map((s) => s.url).join(' '));
	const under = $derived.by(() => {
		void identity;
		void better;
		return untrack(() => set.sizes.findLast(seen) ?? null);
	});
	const suited = $derived(pickImage(set, width, globalThis.devicePixelRatio || 1, 'detail', settings.current.lessData));
	const over = $derived.by((): ImageSet | null => {
		if (better === null) return under ? null : set;
		if (better) return only(better);
		return under && under.url === suited.url ? null : set;
	});
	/** Without anything seen before, the suitable size goes below the better one. */
	const below = $derived(under ? only(under) : better && over ? set : null);

	let underFailed = $state(false);
	let overFailed = $state(false);
	let overReady = $state(false);
	let lower = $state<ReturnType<typeof Picture>>();
	let upper = $state<ReturnType<typeof Picture>>();
	const nothing = $derived((!below || underFailed) && (!over || overFailed));

	$effect(() => {
		void over?.sizes.map((s) => s.url).join(' ');
		overReady = false;
	});
	$effect(() => {
		const state = !over || overReady ? 'ready' : overFailed ? 'failed' : 'loading';
		untrack(() => onbetter?.(state));
	});

	function retry() {
		lower?.retry();
		upper?.retry();
	}
</script>

<div class="layers">
	{#if below}
		<div class="layer">
			<Picture bind:this={lower} bind:failed={underFailed} set={below} use="detail" {width} {alt} {color} own={!!ask} quiet {onsize} />
		</div>
	{/if}
	{#if over}
		<div class="layer">
			<Picture
				bind:this={upper}
				bind:failed={overFailed}
				set={over}
				use="detail"
				{width}
				alt={below ? '' : alt}
				color={below ? 'transparent' : color}
				own={!!ask && !better}
				quiet
				onsize={(w, h) => {
					overReady = true;
					onsize?.(w, h);
				}}
			/>
		</div>
	{/if}
	{#if nothing && usable(set)}
		<div class="retry"><Retry onclick={ask ?? retry} text={ask && t('link.withPinterest')} /></div>
	{/if}
</div>

<style>
	.layers {
		position: relative;
		width: 100%;
		height: 100%;
	}
	.layer {
		position: absolute;
		inset: 0;
	}
	.retry {
		position: absolute;
		inset: 0;
		z-index: 2;
		pointer-events: none;
	}
	.retry :global(button) {
		pointer-events: auto;
	}
</style>
