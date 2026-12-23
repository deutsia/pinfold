<script lang="ts" module>
	import type { HistoryEntry } from '$lib/data/contracts.ts';
	import { alsoClear } from '$lib/list/index.ts';

	/** The list as it was when a picture was opened, per screen. Opening moves the picture to the top of the real list. */
	const left = new Map<string, { id: string; entries: HistoryEntry[] }>();
	alsoClear(() => left.clear());
</script>

<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { screenKey } from '$lib/app/index.ts';
	import type { Pin } from '$lib/api/types.ts';
	import { history as viewed } from '$lib/data/history.svelte.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { Button, Confirm, Header, IconButton, notSaved, PinActions, Row, State, toast } from '$lib/ui/index.ts';
	import DayGrid from '../parts/DayGrid.svelte';
	import { groupByDay } from '../parts/days.ts';

	const key = screenKey();
	const back = left.get(key);
	left.delete(key);
	/** After coming back the pictures stand where they were. What was opened elsewhere meanwhile comes first. */
	const entries = $derived.by(() => {
		if (!back) return viewed.entries;
		const still = new Set(viewed.entries.map((e) => e.pin.id));
		const known = new Set(back.entries.map((e) => e.pin.id));
		return [...viewed.entries.filter((e) => !known.has(e.pin.id)), ...back.entries.filter((e) => still.has(e.pin.id))];
	});
	const days = $derived(groupByDay(entries));
	const mode = $derived(settings.current.history);
	const span = $derived(
		mode === 'session' ? 'Kept until Pinfold closes.' : settings.current.historyDays === 0 ? 'The last 1,000, only on this phone.' : `The last ${settings.current.historyDays} days, only on this phone.`
	);

	let menuPin = $state.raw<Pin | null>(null);
	let clearing = $state(false);
	let busy = $state(false);
	let head = $state(0);

	onMount(async () => {
		if (!back) return;
		await tick();
		requestAnimationFrame(() =>
			document.querySelector<HTMLElement>(`[data-pin="${CSS.escape(back.id)}"] .cover`)?.focus({ preventScroll: true })
		);
	});

	function open(pin: Pin) {
		left.set(key, { id: pin.id, entries });
		void goto(`/pin/${encodeURIComponent(pin.id)}`, { state: { pin } });
	}
	async function turnOn() {
		busy = true;
		const r = await viewed.setMode('keep');
		busy = false;
		if (!r.ok) toast(notSaved(r));
	}
	async function forget(pin: Pin) {
		menuPin = null;
		const r = await viewed.remove(pin.id);
		toast(r.ok ? 'Removed from Recently viewed' : 'Not removed. The phone could not store the change.');
	}
	async function clear() {
		const r = await viewed.clear();
		toast(r.ok ? 'Recently viewed is cleared' : 'Not cleared. The phone could not store the change.');
	}
</script>

<svelte:head><title>Recently viewed</title></svelte:head>

<div class="head" bind:offsetHeight={head}>
	<Header title="Recently viewed" back>
		{#snippet actions()}
			{#if mode !== 'off'}<IconButton name="settings" label="Open history settings" href="/settings/privacy" />{/if}
		{/snippet}
	</Header>
</div>
<main data-screen="recent" style:--head="{head}px">
	{#if days.length > 0}
		<div class="tools">
			<p class="type-small">{span}</p>
			<Button kind="quiet" onclick={() => (clearing = true)}>Clear</Button>
		</div>
		{#each days as day (day.key)}
			<section>
				<h2 class="type-section">{day.name}</h2>
				<DayGrid name={day.name} pins={day.entries.map((e) => e.pin)} onmenu={(p) => (menuPin = p)} onopen={open} />
			</section>
		{/each}
	{:else if mode === 'off'}
		<div class="off">
			<h2 class="type-heading">This is off. Pinfold does not note which pins you open.</h2>
			<p>
				If you turn it on, the pins you open are kept on this phone, {settings.current.historyDays === 0
					? 'up to 1,000 of them'
					: `each for ${settings.current.historyDays} days`}. You can clear them at any time.
			</p>
			<Button kind="main" {busy} onclick={turnOn}>Turn on</Button>
		</div>
	{:else}
		<State empty={{ text: 'Pins you open appear here.' }} />
	{/if}
</main>

<PinActions pin={menuPin} onclose={() => (menuPin = null)} canHide={false}>
	{#snippet extra(pin)}
		<Row title="Remove from Recently viewed" icon="close" onclick={() => forget(pin)} />
	{/snippet}
</PinActions>
<Confirm
	open={clearing}
	title="Clear Recently viewed?"
	text="The list is emptied for good. Saved pins stay."
	action="Clear the list"
	danger
	onconfirm={clear}
	onclose={() => (clearing = false)}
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
		padding-inline: 16px 8px;
		color: var(--ink-2);
	}
	.tools p {
		flex: 1 1 10rem;
	}
	.tools :global(button) {
		margin-inline-start: auto;
	}
	section h2 {
		position: sticky;
		top: var(--head);
		z-index: 1;
		padding: 8px 16px;
		background: var(--ground);
	}
	/* The space a grid leaves for loading more is not needed between days. */
	section :global(.end) {
		min-height: 0;
		padding: 8px 0;
	}
	.off {
		max-width: 32rem;
		padding: 48px 16px 32px;
	}
	.off p {
		margin-block: 8px 24px;
		color: var(--ink-2);
	}
</style>
