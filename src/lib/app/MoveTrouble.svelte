<script lang="ts">
	import type { Pin } from '../api/types.ts';
	import { oldLibrary } from '../data/migrate.ts';
	import { fixedList } from '../list/index.ts';
	import { Button, downloadPin, Picture, PinGrid, pinName, pinSize, Sheet, TabRow } from '../ui/index.ts';
	import { app, boot } from './app.svelte.ts';
	import Trouble from './Trouble.svelte';

	const { pins, collections } = oldLibrary();
	const byId = new Map(pins.map((p) => [p.id, p]));
	const tabs = [{ key: 'all', label: 'All saved' }, ...collections.map((c) => ({ key: `c:${c.id}`, label: c.name }))];

	let tab = $state('all');
	let open = $state.raw<Pin | null>(null);
	let last: Pin | null = null;
	const shown = $derived(open ? (last = open) : last);

	const full = $derived(app.report?.reason === 'full');
	const list = $derived.by(() => {
		const chosen = collections.find((c) => `c:${c.id}` === tab);
		return fixedList(() => (chosen ? chosen.pinIds.flatMap((id) => byId.get(id) ?? []) : pins));
	});
	const ratio = $derived.by(() => {
		const { w, h } = shown ? pinSize(shown) : { w: 0, h: 0 };
		return w > 0 ? Math.min(1.4, h / w) : 1.25;
	});
</script>

{#snippet old()}
	{#if pins.length > 0}
		<section aria-labelledby="old-library">
			<h2 class="type-section" id="old-library">What you saved before</h2>
			<p class="type-small">You can look at it and download pictures. Changes are possible after the move.</p>
			{#if collections.length > 0}<TabRow {tabs} active={tab} onselect={(key) => (tab = key)} label="Collections" />{/if}
			{#key tab}
				<PinGrid {list} filtered={false} onopen={(pin) => (open = pin)} onmenu={(pin) => (open = pin)} label="Saved before" />
			{/key}
		</section>
	{/if}
{/snippet}

<Trouble
	title="Your library is not moved yet"
	text={full
		? "The phone's storage is full. Everything you saved is still here. Free some space, then try again."
		: 'Moving it into this version did not work. Everything you saved is still here, unchanged.'}
	more={old}
>
	<Button kind="main" onclick={() => boot()}>Try again</Button>
	<Button onclick={() => boot({ skipMove: true })}>Go on without it for now</Button>
</Trouble>

<Sheet open={open !== null} title={shown ? shown.title.trim() || pinName(shown) : ''} onclose={() => (open = null)}>
	{#if shown}
		<div class="picture"><Picture set={shown.image} use="detail" alt={pinName(shown)} color={shown.color} {ratio} /></div>
		<Button kind="main" wide icon="download" onclick={() => open && downloadPin(open)}>Download picture</Button>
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
