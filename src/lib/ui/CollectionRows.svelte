<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import { untrack } from 'svelte';
	import { library } from '../data/library.svelte.ts';
	import type { Collection } from '../data/model.ts';
	import Icon from './Icon.svelte';
	import Row from './Row.svelte';
	import Thumb from './Thumb.svelte';

	interface Props {
		onnew: () => void;
		onpick: (c: Collection) => void;
		/** Turns the rows into boxes to check. */
		inside?: ReadonlySet<string>;
		/** Id of a collection that is no choice here. */
		except?: string;
	}
	let { onnew, onpick, inside, except }: Props = $props();

	// The one used last comes first. The rows stay where they are while boxes are checked.
	const used = untrack(() => new Map(library.collections.map((c) => [c.id, c.updatedAt])));
	const since = (c: Collection) => used.get(c.id) ?? Infinity;
	const collections = $derived(library.collections.filter((c) => c.id !== except).toSorted((a, b) => (since(a) === since(b) ? 0 : since(b) - since(a))));
	const cover = (c: Collection) => library.get(c.pinIds[0] ?? '');
</script>

<Row title={t('library.new')} onclick={onnew}>
	{#snippet lead()}<span class="new"><Icon name="plus" /></span>{/snippet}
</Row>
{#each collections as c (c.id)}
	<Row
		title={c.name}
		sub={c.pinIds.length === 0 ? t('count.noPins') : t('count.pins', { count: c.pinIds.length })}
		checked={inside?.has(c.id)}
		box={!!inside}
		onclick={() => onpick(c)}
	>
		{#snippet lead()}<Thumb pin={cover(c)} size={44} />{/snippet}
	</Row>
{/each}

<style>
	.new {
		flex: none;
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		border-radius: 5px;
		background: var(--sunk);
	}
</style>
