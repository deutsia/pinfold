<script lang="ts" module>
	/** Screens turned to "Oldest first". Kept until the app closes. */
	const oldestFirst = new Set<string>();
	/** Visits to All saved that show the pictures in no collection. */
	const looseOnly = new Set<string>();
</script>

<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { tick } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import type { Pin, PinId } from '$lib/api/types.ts';
	import { leaveIfStill, replaceIfStill, screenKey } from '$lib/app/index.ts';
	import { library } from '$lib/data/library.svelte.ts';
	import type { Collection } from '$lib/data/model.ts';
	import {
		Button, CollectionRows, Confirm, focusIsLost, Header, IconButton, notSaved, overlay, PinActions, PinGrid, Row, Sheet, State, TabRow, toast, unsave
	} from '$lib/ui/index.ts';
	import { deleteCollection, putInto, putIntoNew, removeFromCollection } from './jobs.ts';
	import { downloads } from './downloads.svelte.ts';
	import { looseIds, monthsOf, pinCount, pinsOf, savedList } from './local.ts';
	import { progressOf } from '../../board/save-board.svelte.ts';
	import AddPictures from './AddPictures.svelte';
	import BoardProgress from './BoardProgress.svelte';
	import CollectionMenu from './CollectionMenu.svelte';
	import NameSheet from './NameSheet.svelte';
	import SelectBar from './SelectBar.svelte';

	let { id, all }: { id: string; all: boolean } = $props();

	const collection = $derived(all ? null : (library.collections.find((c) => c.id === id) ?? null));
	const name = $derived(all ? t('library.allSaved') : (collection?.name ?? t('place.collection')));

	// svelte-ignore state_referenced_locally
	const sortKey = all ? '' : id;
	let oldest = $state(oldestFirst.has(sortKey));
	const saved = $derived(all ? library.pins.map((s) => s.pin) : collection ? pinsOf(collection) : []);
	const list = savedList(() => pins);
	const key = screenKey();

	let loose = $state(looseOnly.has(key));
	const looseOnes = $derived(all ? looseIds() : new Set<PinId>());
	const tabs = $derived(all && library.collections.length > 0 && (loose || looseOnes.size > 0));
	/** What the open tab has, newest first. */
	const shown = $derived(tabs && loose ? saved.filter((p) => looseOnes.has(p.id)) : saved);
	const pins = $derived(oldest ? shown.toReversed() : shown);
	const months = $derived(all ? monthsOf(pins) : []);
	const progress = $derived(collection && progressOf(collection));

	let menuPin = $state.raw<Pin | null>(null);
	let more = $state(false);
	let renaming = $state(false);
	/** The list of collections is open, or the name of a new one is asked for. */
	let choosing = $state(false);
	let creating = $state(false);
	/** Taken out of this collection when they go into the other one. */
	let moving = $state(false);
	/** Pictures are being ticked for this collection. */
	let filling = $state(false);
	let head = $state(0);
	let confirming = $state(false);
	let leaving = $state(false);

	let selected = $state.raw<ReadonlySet<PinId> | null>(null);
	/** Only what can be seen here: ticks of the other tab wait there. */
	const chosen = $derived(selected ? shown.filter((p) => selected?.has(p.id)) : []);
	const every = $derived(!!selected && pins.every((p) => selected?.has(p.id)));
	const loading = downloads(downloaded);
	const job = $derived(loading.job);

	const selecting = $derived(selected !== null);
	// Back ends the selection before it leaves the screen.
	$effect(() => {
		if (!selecting) return;
		const release = overlay.push(endSelection);
		return () => {
			release();
			// The buttons for selected pictures are gone. A picture that was ticked last takes the focus itself.
			requestAnimationFrame(() => {
				if (focusIsLost()) tools?.querySelector<HTMLElement>('[data-select]')?.focus({ preventScroll: true });
			});
		};
	});

	function endSelection() {
		loading.stopOwn();
		selected = null;
	}
	let tools = $state<HTMLElement>();
	async function startSelection() {
		selected = new Set();
		await tick();
		// The button that was pressed is gone.
		tools?.querySelector('button')?.focus({ preventScroll: true });
	}
	function choose(pin: Pin) {
		if (job || !selected) return;
		const next = new Set(selected);
		if (!next.delete(pin.id)) next.add(pin.id);
		selected = next;
	}
	function chooseAll() {
		const next = new Set(selected);
		for (const { id } of pins) every ? next.delete(id) : next.add(id);
		selected = next;
	}
	function show(tab: string) {
		loose = tab === 'loose';
		if (loose) looseOnly.add(key);
		else looseOnly.delete(key);
	}
	function sort() {
		oldest = !oldest;
		if (oldest) oldestFirst.add(sortKey);
		else oldestFirst.delete(sortKey);
		scrollTo(0, 0);
	}

	/** Takes the ticks off these. The selection ends with the last one, also counting those of the other tab. */
	function done(pins: Pin[]) {
		if (!selected) return;
		const gone = new Set(pins.map((p) => p.id));
		const rest = saved.filter((p) => selected?.has(p.id) && !gone.has(p.id));
		selected = rest.length > 0 ? new Set(rest.map((p) => p.id)) : null;
	}
	function downloaded(wanted: Pin[], left: Pin[]) {
		// What was ticked before "Try again" stays ticked.
		const missing = new Set(left);
		done(wanted.filter((p) => !missing.has(p)));
	}

	function remove() {
		if (collection) void removeHere(collection, chosen);
		// The whole library at once is asked about, everything else can be undone.
		else if (chosen.length === saved.length && chosen.length > 1) confirming = true;
		else void removeEverywhere();
	}
	async function removeHere(c: Collection, wanted: Pin[]) {
		if (await removeFromCollection(c, wanted)) done(wanted);
	}
	async function removeEverywhere() {
		confirming = false;
		const wanted = chosen;
		if (await unsave(wanted)) done(wanted);
	}

	function chooseFor(move: boolean) {
		moving = move;
		choosing = true;
	}
	const from = $derived(moving ? (collection ?? undefined) : undefined);
	async function put(into: Collection) {
		choosing = false;
		const wanted = chosen;
		if (await putInto(into, wanted, from)) done(wanted);
	}
	async function putNew(name: string) {
		const wanted = chosen;
		const ok = await putIntoNew(name, wanted, from);
		if (ok) done(wanted);
		return ok;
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
	async function destroy(_: Collection, unsave: boolean) {
		more = false;
		if (!collection) return;
		leaving = true;
		if (!(await deleteCollection(collection, unsave))) leaving = false;
		else if (cameFromLibrary) await leaveIfStill(key);
		else await replaceIfStill(key, '/library');
	}

	function fromMenu(run: (pin: Pin) => unknown) {
		const pin = menuPin;
		menuPin = null;
		if (pin) void run(pin);
	}

	const canFill = $derived(!!collection && library.pins.length > collection.pinIds.length);
	const empty = $derived.by(() => {
		if (tabs && loose) return { text: t('library.looseNone') };
		if (all) return { text: t('library.empty'), print: true, action: t('library.find'), href: '/search' };
		const text = t('library.nothingIn', { name });
		return canFill
			? { text, more: t('library.fill'), action: t('library.addPictures'), onaction: () => (filling = true) }
			: { text, more: t('library.fillLater'), action: t('library.find'), href: '/search' };
	});
</script>

<svelte:head><title>{name}</title></svelte:head>

<div class="head" bind:offsetHeight={head}>
	{#if selected}
		<Header title={chosen.length === 0 ? t('select.none') : t('select.count', { count: chosen.length })} back={endSelection} />
	{:else if !filling || !collection}
		<Header title={name} back>
			{#snippet actions()}
				{#if collection && !leaving}<IconButton name="more" label={t('library.menu')} aria-haspopup="dialog" onclick={() => (more = true)} />{/if}
			{/snippet}
		</Header>
	{/if}
</div>
<main data-screen="collection" style:--head="{head}px">
	{#if filling && collection}
		<AddPictures {collection} onclose={() => (filling = false)} />
	{:else if !all && !collection}
		{#if !leaving}
			<State empty={{ text: t('library.gone'), action: t('library.goTo'), href: '/library' }} />
		{/if}
	{:else}
		{#if tabs}
			<TabRow
				label={t('library.which')}
				tabs={[{ key: 'all', label: t('all.everything') }, { key: 'loose', label: t('library.loose') }]}
				active={loose ? 'loose' : 'all'}
				onselect={show}
			/>
		{/if}
		{#if progress && collection && !selected}<BoardProgress {collection} {progress} />{/if}
		{#if pins.length > 0 && !(progress?.running && !selected)}
			<div class="tools" bind:this={tools}>
				<p class="type-small" role="status">{selected ? t('select.of', { number: chosen.length, total: pins.length }) : pinCount(pins.length)}</p>
				<div>
					{#if selected}
						<Button kind="quiet" disabled={job !== null} onclick={chooseAll}>{t(every ? 'select.clear' : 'select.all')}</Button>
					{:else}
						{#if all && pins.length > 1}<Button kind="quiet" aria-label={t(oldest ? 'library.sortOldest' : 'library.sortNewest')} onclick={sort}>{t(oldest ? 'library.oldest' : 'library.newest')}</Button>{/if}
						<Button kind="quiet" disabled={job !== null} data-select onclick={startSelection}>{t('select.start')}</Button>
						{#if canFill}<Button kind="quiet" onclick={() => (filling = true)}>{t('library.addPictures')}</Button>{/if}
					{/if}
				</div>
			</div>
		{/if}
		{#if pins.length > 0 || !progress?.running}
			{#key loose}
				<PinGrid
					{list}
					filtered={false}
					folds={false}
					screenKey={key + (loose ? '-loose' : '')}
					label={name}
					groups={months}
					{selected}
					onselect={choose}
					onmenu={(pin) => (menuPin = pin)}
					{empty}
				/>
			{/key}
		{/if}
	{/if}
</main>

{#if selected || job}
	<SelectBar count={chosen.length} {job} {all} onadd={() => chooseFor(false)} onmove={() => chooseFor(true)} ondownload={() => loading.start(chosen)} onremove={remove} onstop={loading.stop} />
{/if}

<PinActions pin={menuPin} onclose={() => (menuPin = null)} canHide={false}>
	{#snippet extra(pin)}
		{#if collection}
			<Row title={t('library.removeFrom', { name: collection.name })} icon="close" onclick={() => fromMenu(() => collection && removeHere(collection, [pin]))} />
		{/if}
		{#if !job}<Row title={t('select.start')} icon="check" onclick={() => fromMenu(() => (selected = new Set([pin.id])))} />{/if}
	{/snippet}
</PinActions>

<CollectionMenu collection={more ? collection : null} onclose={() => (more = false)} onrename={() => (renaming = true)} ondelete={destroy} order={{ oldest, turn: sort }} />

<NameSheet open={renaming} title={t('library.rename')} action={t('library.saveName')} {name} own={id} onsave={rename} onclose={() => (renaming = false)} />

<Sheet open={choosing} title={t(moving ? 'select.moveTitle' : 'select.addTitle', { count: chosen.length })} whole onclose={() => (choosing = false)}>
	<CollectionRows
		except={collection?.id}
		onpick={put}
		onnew={() => {
			choosing = false;
			creating = true;
		}}
	/>
</Sheet>
<NameSheet open={creating} title={t('library.new')} action={t(moving ? 'library.createMove' : 'library.createAdd')} onsave={putNew} onclose={() => (creating = false)} />

<Confirm
	open={confirming}
	title={t('select.unsaveTitle', { count: chosen.length })}
	text={t('select.unsaveText')}
	action={t('select.unsaveAction', { count: chosen.length })}
	danger
	onconfirm={() => void removeEverywhere()}
	onclose={() => (confirming = false)}
/>

<style>
	.head {
		position: sticky;
		top: 0;
		z-index: var(--layer-bar);
	}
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
