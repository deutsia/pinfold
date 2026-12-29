<script lang="ts">
	import { onDestroy } from 'svelte';
	import { facts, number, t } from '$lib/i18n/index.svelte.ts';
	import { applyBackup, type BackupPreview } from '$lib/data/backup.ts';
	import { library } from '$lib/data/library.svelte.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { clearScreens } from '$lib/list/index.ts';
	import { Button, notSaved, Switch, toast } from '$lib/ui/index.ts';
	import { day } from '../../settings/files.ts';
	import { differing } from '../../settings/looks.ts';

	/** What is in a backup, before it is added. `onadded` is not called once this is no longer shown. */
	let { preview, onadded }: { preview: BackupPreview; onadded: () => unknown } = $props();

	const wasEmpty = library.pins.length === 0 && library.collections.length === 0;
	/** The settings here stay as they are, unless this phone has nothing yet. */
	let useSettings = $state(wasEmpty);
	let busy = $state(false);
	/** The user went on to something else. */
	let gone = false;
	onDestroy(() => (gone = true));
	// Read once: they stop differing when they are applied.
	const before = settings.current;
	const others = $derived(differing(before, preview.data.settings));

	const rows = $derived.by(() => {
		const { counts } = preview;
		const { pins, newPins } = counts;
		const all: [string, number, string?][] = [
			[t('import.rowPins'), pins, newPins === pins ? undefined : t('import.rowPinsNew', { total: pins, count: newPins })],
			[t('import.rowCollections'), counts.collections],
			[t('import.rowFollows'), counts.follows],
			[t('import.rowHiddenPins'), counts.hiddenPins],
			[t('import.rowHiddenPeople'), counts.hiddenPeople]
		];
		return all.filter(([, n]) => n > 0).map(([label, n, value = number(n)]) => ({ label, value }));
	});

	async function add() {
		const { data, counts } = preview;
		busy = true;
		const { hideAi, hideShopping } = settings.current;
		const result = await applyBackup({ ...preview, data: { ...data, settings: useSettings ? data.settings : {} } });
		busy = false;
		if (!result.ok) return toast(notSaved(result));
		// What was loaded before was sorted out by the old choice.
		if (settings.current.hideAi !== hideAi || settings.current.hideShopping !== hideShopping) clearScreens();
		if (wasEmpty && counts.pins > 0) toast(t('backup.isBack'));
		else toast(counts.newPins > 0 ? t('import.doneNew', { count: counts.newPins }) : t('import.done'));
		if (!gone) onadded();
	}
</script>

<section>
	{#if rows.length === 0 && others.length === 0}
		<h2 class="type-heading">{t('import.empty')}</h2>
	{:else}
		<h2 class="type-heading">{t(preview.kind === 'backup' ? 'import.backup' : 'import.follows')}</h2>
		{#if preview.madeAt}<p>{t('backup.madeOn', { date: day(preview.madeAt) })}</p>{/if}
		{#if rows.length > 0}
			<dl>
				{#each rows as row (row.label)}
					<div><dt>{row.label}</dt><dd>{row.value}</dd></div>
				{/each}
			</dl>
		{/if}
		{#if others.length > 0}
			<Switch label={t('import.useLook')} sub={facts(others)} checked={useSettings} onchange={(v) => (useSettings = v)} />
		{/if}
		<p>{t('import.adds')}</p>
		{#if preview.rejected > 0}<p>{t('import.leftOut', { count: preview.rejected })}</p>{/if}
		<Button kind="main" wide {busy} disabled={rows.length === 0 && !useSettings} onclick={add}>{t('import.all')}</Button>
	{/if}
</section>

<style>
	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 16px;
		padding: 8px 16px 24px;
	}
	p,
	dt {
		color: var(--ink-2);
	}
	h2 + p {
		margin-top: -8px;
	}
	dl div {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 2px 16px;
		padding-block: 8px;
	}
	dd {
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
</style>
