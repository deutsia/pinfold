<script lang="ts">
	import type { ImageSet } from '../api/types.ts';
	import { fitWords } from './fit-words.ts';
	import { longPress } from './long-press.ts';
	import Picture from './Picture.svelte';

	interface Cover { image: ImageSet | string; color?: string }
	interface Props {
		name: string;
		/** Small text under the name, such as "31 pins". */
		sub?: string;
		/** Up to three: one large, two small. An address or the pictures of a pin. */
		covers: (Cover | null)[];
		href: string;
		/** Stands alone in its row, so it needs larger pictures. */
		wide?: boolean;
		onclick?: (e: MouseEvent) => void;
		/** For a long press. */
		onmenu?: () => void;
	}
	let { name, sub, covers, href, wide = false, onclick, onmenu }: Props = $props();

	const shown = $derived(covers.filter((c): c is Cover => c !== null).slice(0, 3));
	const slots = $derived(shown.length === 1 ? shown : [0, 1, 2].map((i) => shown[i] ?? null));
	const asSet = (image: ImageSet | string): ImageSet =>
		typeof image === 'string' ? { sizes: [{ url: image, w: 0, h: 0 }], original: null } : image;
</script>

<a {href} {onclick} draggable="false" {@attach onmenu && longPress(onmenu)}>
	<span class={['covers', { one: shown.length === 1 }]}>
		{#each slots as c, i (i)}
			<span>
				{#if c}<Picture set={asSet(c.image)} color={c.color} width={(i === 0 ? 100 : 70) * (wide ? 2 : 1)} quiet />{/if}
			</span>
		{/each}
	</span>
	<span class="type-label name" {@attach fitWords(name)}><bdi>{name}</bdi></span>
	{#if sub}<span class="type-small sub" {@attach fitWords(sub)}>{sub}</span>{/if}
</a>

<style>
	a {
		display: block;
		min-width: 0;
		border-radius: 6px;
		color: var(--ink);
		text-decoration: none;
		transition: opacity 80ms linear;
	}
	a:active {
		opacity: 0.75;
	}
	.covers {
		display: grid;
		grid-template: 1fr 1fr / 3fr 2fr;
		gap: 3px;
		aspect-ratio: 158 / 128;
		margin-bottom: 8px;
		border-radius: 6px;
		overflow: hidden;
	}
	.covers > span {
		min-width: 0;
		min-height: 0;
		overflow: hidden;
		background: var(--sunk);
	}
	.covers > span:first-child {
		grid-row: 1 / 3;
	}
	.one > span:first-child {
		grid-column: 1 / 3;
	}
	/* A tile as wide as the screen, where large text leaves room for only one. */
	@container tile (min-width: 240px) {
		.covers {
			aspect-ratio: 2;
		}
	}
	.name,
	.sub {
		hyphens: auto;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
	}
	.sub {
		margin-top: 2px;
		color: var(--ink-2);
	}
</style>
