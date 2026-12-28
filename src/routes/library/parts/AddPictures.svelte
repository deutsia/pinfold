<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import type { Pin, PinId } from '$lib/api/types.ts';
	import { library } from '$lib/data/library.svelte.ts';
	import type { Collection } from '$lib/data/model.ts';
	import { fixedList } from '$lib/list/index.ts';
	import { BarBelow, Button, Header, overlay, PinGrid, Sheet, TabRow } from '$lib/ui/index.ts';
	import { putInto } from './jobs.ts';
	import { looseIds } from './local.ts';

	/** Saved pictures to tick for a collection. */
	let { collection, onclose }: { collection: Collection; onclose: () => void } = $props();

	const inside = $derived(new Set(collection.pinIds));
	const all = $derived(library.pins.map((s) => s.pin).filter((p) => !inside.has(p.id)));
	const looseOnes = $derived.by(() => {
		const ids = looseIds();
		return all.filter((p) => ids.has(p.id));
	});
	const tabs = $derived(looseOnes.length > 0 && looseOnes.length < all.length);
	let tab = $state('all');
	const list = fixedList(() => (tabs && tab === 'loose' ? looseOnes : all));

	let ticked = $state.raw<ReadonlySet<PinId>>(new Set());
	const chosen = $derived(all.filter((p) => ticked.has(p.id)));
	let asking = $state(false);
	let busy = $state(false);

	onMount(() => scrollTo(0, 0));
	// Back asks before it throws the ticks away.
	$effect(() => {
		if (!asking) return overlay.push(leave);
	});
	function leave() {
		if (chosen.length > 0) asking = true;
		else onclose();
	}
	function tick(pin: Pin) {
		const next = new Set(ticked);
		if (!next.delete(pin.id)) next.add(pin.id);
		ticked = next;
	}
	async function add() {
		if (busy) return;
		busy = true;
		const done = await putInto(collection, chosen);
		busy = false;
		if (done) onclose();
		else asking = false;
	}
	const addText = $derived(t('select.addAction', { count: chosen.length }));
</script>

<Header title={t('select.addTo', { name: collection.name })} back={leave} close sticky />
{#if tabs}
	<div class="tabs">
		<TabRow
			label={t('library.which')}
			tabs={[{ key: 'all', label: t('all.everything') }, { key: 'loose', label: t('library.loose') }]}
			active={tab}
			onselect={(key) => (tab = key)}
		/>
	</div>
{/if}
{#key tab}
	<PinGrid {list} filtered={false} folds={false} label={t('library.allSaved')} selected={ticked} onselect={tick} />
{/key}

<BarBelow label={t('select.bar')}>
	<div class="add">
		<Button kind="main" wide {busy} disabled={chosen.length === 0} onclick={add}>{chosen.length === 0 ? t('select.none') : addText}</Button>
	</div>
</BarBelow>

<Sheet open={asking} title={t('select.leaveTitle', { count: chosen.length })} onclose={() => (asking = false)}>
	<div class="ask">
		<Button kind="main" wide {busy} onclick={add}>{addText}</Button>
		<Button wide onclick={onclose}>{t('select.leave')}</Button>
	</div>
</Sheet>

<style>
	.tabs {
		margin-bottom: 8px;
	}
	.add {
		flex: 1;
		min-width: 0;
		padding: 8px 16px;
	}
	.ask {
		display: grid;
		gap: 8px;
	}
</style>
