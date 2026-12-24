<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import type { Pin } from '../api/types.ts';
	import { oldLibrary } from '../data/migrate.ts';
	import { fixedList } from '../list/index.ts';
	import { Button, downloadPin, Picture, PinGrid, pinName, pinSize, Sheet, TabRow } from '../ui/index.ts';

	/** What the version before saved, to look at. Nothing here writes to the store. Empty when there is nothing. */
	let { title, text }: { title: string; text: string } = $props();

	const { pins, collections } = oldLibrary();
	const byId = new Map(pins.map((p) => [p.id, p]));
	const tabs = $derived([{ key: 'all', label: t('library.allSaved') }, ...collections.map((c) => ({ key: `c:${c.id}`, label: c.name }))]);

	let tab = $state('all');
	let open = $state.raw<Pin | null>(null);
	let last: Pin | null = null;
	const shown = $derived(open ? (last = open) : last);

	const list = $derived.by(() => {
		const chosen = collections.find((c) => `c:${c.id}` === tab);
		return fixedList(() => (chosen ? chosen.pinIds.flatMap((id) => byId.get(id) ?? []) : pins));
	});
	const ratio = $derived.by(() => {
		const { w, h } = shown ? pinSize(shown) : { w: 0, h: 0 };
		return w > 0 ? Math.min(1.4, h / w) : 1.25;
	});
</script>

{#if pins.length > 0}
	<section aria-labelledby="old-library">
		<h2 class="type-section" id="old-library">{title}</h2>
		<p class="type-small">{text}</p>
		{#if collections.length > 0}<TabRow {tabs} active={tab} onselect={(key) => (tab = key)} label={t('library.collections')} />{/if}
		{#key tab}
			<PinGrid {list} filtered={false} onopen={(pin) => (open = pin)} onmenu={(pin) => (open = pin)} label={t('trouble.beforeList')} />
		{/key}
	</section>
{/if}

<Sheet open={open !== null} title={shown ? shown.title.trim() || pinName(shown) : ''} onclose={() => (open = null)}>
	{#if shown}
		<div class="picture"><Picture set={shown.image} use="detail" alt={pinName(shown)} color={shown.color} {ratio} /></div>
		<Button kind="main" wide icon="download" onclick={() => open && downloadPin(open)}>{t('pin.downloadPicture')}</Button>
	{/if}
</Sheet>

<style>
	section {
		margin-top: 40px;
	}
	h2,
	p {
		padding-inline: 16px;
	}
	p {
		margin-block: 4px 12px;
		color: var(--ink-2);
	}
	.picture {
		margin-bottom: 16px;
		border-radius: 6px;
		overflow: hidden;
	}
</style>
