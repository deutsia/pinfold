<script lang="ts" module>
	import { sentences, t } from '$lib/i18n/index.svelte.ts';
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
	import { HISTORY_LIMIT } from '$lib/data/tables.svelte.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { Button, fitWords, Header, notSaved, offerUndo, PinActions, Row, toast } from '$lib/ui/index.ts';
	import { clearViewed } from '../../settings/change.ts';
	import HowLong from '../../settings/HowLong.svelte';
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
	const keptDays = $derived(settings.current.historyDays);
	const span = $derived(
		mode === 'session' ? t('recent.session') : keptDays === 0 ? t('recent.limit', { count: HISTORY_LIMIT }) : t('recent.days', { count: keptDays })
	);

	const offer = $derived.by(() => {
		if (settings.current.historyOn === 'session') return t('recent.offerSession');
		return keptDays === 0 ? t('recent.offerText', { count: HISTORY_LIMIT }) : t('recent.offerDays', { count: keptDays });
	});

	let menuPin = $state.raw<Pin | null>(null);
	let choosing = $state(false);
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
		const r = await viewed.setMode(settings.current.historyOn);
		busy = false;
		if (!r.ok) toast(notSaved(r));
	}
	async function forget(pin: Pin) {
		menuPin = null;
		const { result, undo, possible } = await viewed.remove(pin.id);
		if (!result.ok) return toast(t('fail.notRemoved'));
		offerUndo('forget', [{ pin, possible }], (one) => one.pin.id, undo, {
			say: (all) => ({ text: t('recent.removed', { count: all.length }), pins: all.map((one) => one.pin) }),
			still: (one) => one.possible()
		});
	}
</script>

<svelte:head><title>{t('place.recent')}</title></svelte:head>

<div class="head" bind:offsetHeight={head}>
	<Header title={t('place.recent')} back />
</div>
<main data-screen="recent" style:--head="{head}px" style:--heading="3rem">
	{#if days.length > 0}
		<div class="tools">
			<p class="type-small">{span}</p>
			<div>
				<Button kind="quiet" aria-label={t('recent.changeLabel')} onclick={() => (choosing = true)}>{t('recent.change')}</Button>
				<Button kind="quiet" onclick={clearViewed}>{t('recent.clear')}</Button>
			</div>
		</div>
		{#each days as day (day.key)}
			<section>
				<h2 class="type-section">{day.name}</h2>
				<DayGrid name={day.name} pins={day.entries.map((e) => e.pin)} onmenu={(p) => (menuPin = p)} onopen={open} />
			</section>
		{/each}
	{:else if mode === 'off'}
		<div class="off">
			<h2 class="type-heading" {@attach fitWords(t('recent.offer'))}>{t('recent.offer')}</h2>
			<p>{offer}</p>
			<Button kind="main" {busy} onclick={turnOn}>{t('all.turnOn')}</Button>
		</div>
	{:else}
		<div class="off">
			<h2 class="type-heading" {@attach fitWords(t('recent.isOn'))}>{t('recent.isOn')}</h2>
			<p>{sentences(t('recent.empty'), span)}</p>
			<div class="start"><Button kind="quiet" onclick={() => (choosing = true)}>{t('recent.changeLabel')}</Button></div>
		</div>
	{/if}
</main>

<PinActions pin={menuPin} onclose={() => (menuPin = null)} canHide={false}>
	{#snippet extra(pin)}
		<Row title={t('recent.remove')} icon="close" onclick={() => forget(pin)} />
	{/snippet}
</PinActions>
<HowLong open={choosing} onclose={() => (choosing = false)} canStop />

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
	.tools div {
		display: flex;
		flex-wrap: wrap;
		margin-inline-start: auto;
	}
	/* Its words start where the others do. */
	.start {
		margin-inline-start: -8px;
	}
	.start :global(button) {
		text-align: start;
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
