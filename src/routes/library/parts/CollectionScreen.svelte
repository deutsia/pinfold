<script lang="ts" module>
	/** Screens turned to "Oldest first". Kept until the app closes. */
	const oldestFirst = new Set<string>();
</script>

<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { onDestroy } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import type { Pin, PinId } from '$lib/api/types.ts';
	import { leaveScreen, screenKey } from '$lib/app/index.ts';
	import { library } from '$lib/data/library.svelte.ts';
	import type { Collection } from '$lib/data/model.ts';
	import {
		Button, Confirm, Header, IconButton, notSaved, overlay, PinActions, PinGrid, Row, Sheet, State, toast
	} from '$lib/ui/index.ts';
	import { addToCollection, deleteCollection, downloadAll, removeFromCollection, removeFromLibrary, saveAsFile, shareAsFile, type Step } from './jobs.ts';
	import { pinCount, pinsOf, savedList } from './local.ts';
	import NameSheet from './NameSheet.svelte';
	import SelectBar, { type Job } from './SelectBar.svelte';

	let { id, all }: { id: string; all: boolean } = $props();

	const collection = $derived(all ? null : (library.collections.find((c) => c.id === id) ?? null));
	const name = $derived(all ? t('library.allSaved') : (collection?.name ?? t('place.collection')));

	// svelte-ignore state_referenced_locally
	const sortKey = all ? '' : id;
	let oldest = $state(oldestFirst.has(sortKey));
	/** While pins are removed one by one the list stands still. */
	let frozen = $state.raw<Pin[] | null>(null);
	const saved = $derived(all ? library.pins.map((s) => s.pin) : collection ? pinsOf(collection) : []);
	const pins = $derived(frozen ?? (oldest ? saved.toReversed() : saved));
	const list = savedList(() => pins);
	const key = screenKey();

	let menuPin = $state.raw<Pin | null>(null);
	let more = $state(false);
	let renaming = $state(false);
	let adding = $state(false);
	let creating = $state(false);
	let confirming = $state(false);
	let leaving = $state(false);

	let selected = $state.raw<ReadonlySet<PinId> | null>(null);
	const chosen = $derived(selected ? pins.filter((p) => selected?.has(p.id)) : []);
	const every = $derived(chosen.length === pins.length);
	let job = $state.raw<Job | null>(null);
	let stopped = false;

	const selecting = $derived(selected !== null);
	// Back ends the selection before it leaves the screen.
	$effect(() => {
		if (selecting) return overlay.push(endSelection);
	});
	onDestroy(() => (stopped = true));

	function endSelection() {
		stopped = true;
		selected = null;
	}
	function choose(pin: Pin) {
		if (job || !selected) return;
		const next = new Set(selected);
		if (!next.delete(pin.id)) next.add(pin.id);
		selected = next;
	}
	function sort() {
		oldest = !oldest;
		if (oldest) oldestFirst.add(sortKey);
		else oldestFirst.delete(sortKey);
		scrollTo(0, 0);
	}

	/** Runs work on the chosen pins, with its progress in the bar. */
	async function work<T>(text: Job['text'], total: number, run: (step: Step) => Promise<T>): Promise<T> {
		stopped = false;
		job = { text, done: 0, total };
		try {
			return await run((done) => {
				if (stopped) return false;
				job = { text, done, total };
				return true;
			});
		} finally {
			job = null;
		}
	}

	async function download() {
		const left = await work('job.downloading', chosen.length, (step) => downloadAll(chosen, step));
		if (selected) selected = left.length > 0 ? new Set(left.map((p) => p.id)) : null;
	}

	function remove() {
		if (all) confirming = true;
		else if (collection) void removeHere(collection, chosen.map((p) => p.id));
	}
	async function removeHere(c: Collection, ids: PinId[]) {
		if (await removeFromCollection(c, ids)) selected = null;
	}
	async function removeEverywhere() {
		const ids = chosen.map((p) => p.id);
		confirming = false;
		frozen = pins;
		await work('job.removing', ids.length, (step) => removeFromLibrary(ids, step));
		frozen = null;
		if (selected && chosen.length === 0) selected = null;
	}

	async function addTo(c: Collection) {
		const wanted = chosen;
		adding = false;
		if (await work('job.adding', wanted.length, (step) => addToCollection(c, wanted, step))) selected = null;
	}
	async function addToNew(wanted: string) {
		const { result } = await library.createCollection(wanted, chosen);
		if (result.ok) {
			toast(t('job.added', { count: chosen.length, name: wanted }));
			selected = null;
		} else toast(notSaved(result));
		return result.ok;
	}

	async function rename(wanted: string) {
		const r = await library.renameCollection(id, wanted);
		if (!r.ok) toast(notSaved(r));
		return r.ok;
	}

	let cameFromLibrary = false;
	afterNavigate(({ from, type }) => {
		if (type !== 'popstate') cameFromLibrary = from?.route.id === '/library';
	});
	async function destroy() {
		more = false;
		if (!collection) return;
		leaving = true;
		if (!(await deleteCollection(collection))) leaving = false;
		else if (cameFromLibrary) await leaveScreen();
		else await goto('/library', { replaceState: true });
	}

	function then(run: (c: Collection) => unknown) {
		return () => {
			more = false;
			if (collection) void run(collection);
		};
	}
	function fromMenu(run: (pin: Pin) => unknown) {
		const pin = menuPin;
		menuPin = null;
		if (pin) void run(pin);
	}

	const total = $derived(pinCount(pins.length));
</script>

<svelte:head><title>{name}</title></svelte:head>

{#if selected}
	<Header title={chosen.length === 0 ? t('select.none') : t('select.count', { count: chosen.length })} back={endSelection} sticky />
{:else}
	<Header title={name} back sticky>
		{#snippet actions()}
			{#if collection && !leaving}<IconButton name="more" label={t('library.menu')} aria-haspopup="dialog" onclick={() => (more = true)} />{/if}
		{/snippet}
	</Header>
{/if}
<main data-screen="collection">
	{#if !all && !collection}
		{#if !leaving}
			<State empty={{ text: t('library.gone'), action: t('library.goTo'), href: '/library' }} />
		{/if}
	{:else}
		{#if pins.length > 0}
			<div class="tools">
				<p class="type-small">{selected ? t('select.of', { number: chosen.length, total: pins.length }) : total}</p>
				<div>
					{#if selected}
						<Button kind="quiet" disabled={job !== null} onclick={() => (selected = new Set(every ? [] : pins.map((p) => p.id)))}>
							{t(every ? 'select.clear' : 'select.all')}
						</Button>
					{:else}
						{#if pins.length > 1}<Button kind="quiet" aria-label={t(oldest ? 'library.sortOldest' : 'library.sortNewest')} onclick={sort}>{t(oldest ? 'library.oldest' : 'library.newest')}</Button>{/if}
						<Button kind="quiet" onclick={() => (selected = new Set())}>{t('select.start')}</Button>
					{/if}
				</div>
			</div>
		{/if}
		<PinGrid
			{list}
			filtered={false}
			folds={false}
			screenKey={key}
			label={name}
			{selected}
			onselect={choose}
			onmenu={(pin) => (menuPin = pin)}
			empty={all
				? { text: t('library.empty'), print: true, action: t('library.find'), href: '/search' }
				: { text: t('library.collectionEmpty'), print: true, action: t('library.addFromAll'), href: '/library/all' }}
		/>
	{/if}
</main>

{#if selected}
	<SelectBar count={chosen.length} {job} onadd={() => (adding = true)} ondownload={download} onremove={remove} onstop={() => (stopped = true)} />
{/if}

<PinActions pin={menuPin} onclose={() => (menuPin = null)} canHide={false}>
	{#snippet extra(pin)}
		{#if collection}
			<Row title={t('library.removeFrom', { name: collection.name })} icon="close" onclick={() => fromMenu(() => collection && removeHere(collection, [pin.id]))} />
		{/if}
		<Row title={t('select.start')} icon="check" onclick={() => fromMenu(() => (selected = new Set([pin.id])))} />
	{/snippet}
</PinActions>

<Sheet open={more} title={name} onclose={() => (more = false)}>
	<Row title={t('library.rename')} icon="edit" onclick={then(() => (renaming = true))} />
	{#if pins.length > 0}
		<Row title={t('library.shareFile')} sub={t('library.shareFileText')} icon="share" onclick={then(shareAsFile)} />
		<Row title={t('library.saveFile')} icon="download" onclick={then(saveAsFile)} />
	{/if}
	<Row title={t('library.delete')} sub={pins.length > 0 ? t('library.deleteText') : null} icon="delete" danger onclick={destroy} />
</Sheet>

<NameSheet open={renaming} title={t('library.rename')} action={t('library.saveName')} {name} own={id} onsave={rename} onclose={() => (renaming = false)} />

<Sheet open={adding} title={t('select.addTitle', { count: chosen.length })} onclose={() => (adding = false)}>
	{#each library.collections.filter((c) => c.id !== collection?.id) as c (c.id)}
		<Row title={c.name} sub={pinCount(c.pinIds.length)} onclick={() => addTo(c)} />
	{/each}
	<Row
		title={t('library.new')}
		icon="plus"
		onclick={() => {
			adding = false;
			creating = true;
		}}
	/>
</Sheet>
<NameSheet open={creating} title={t('library.new')} action={t('library.createAdd')} onsave={addToNew} onclose={() => (creating = false)} />

<Confirm
	open={confirming}
	title={t('select.removeTitle', { count: chosen.length })}
	text={t('select.removeText')}
	action={t('select.removeAction', { count: chosen.length })}
	danger
	onconfirm={() => void removeEverywhere()}
	onclose={() => (confirming = false)}
/>

<style>
	.tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		column-gap: 8px;
		min-height: 48px;
		margin-bottom: 8px;
		padding-inline: 16px 8px;
	}
	.tools div {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		column-gap: 8px;
		margin-inline-start: auto;
	}
	.tools p {
		color: var(--ink-2);
		font-variant-numeric: tabular-nums;
	}
</style>
