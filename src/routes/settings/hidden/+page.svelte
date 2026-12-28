<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import type { PersonRef, Pin } from '$lib/api/types.ts';
	import { hidden } from '$lib/data/hidden.svelte.ts';
	import type { SaveResult } from '$lib/data/model.ts';
	import { Button, Header, IconButton, PersonRow, Picture, pinName, Row, toast } from '$lib/ui/index.ts';

	const STEP = 50;
	let most = $state(STEP);

	async function show(done: string, unhide: Promise<SaveResult>, again: () => Promise<SaveResult>, still: () => boolean) {
		if (!(await unhide).ok) return toast(t('fail.notChanged'));
		toast(done, {
			label: t('all.undo'),
			run: async () => {
				if (!(await again()).ok) toast(t('fail.notHidden'));
			}
		}, { still });
	}
	const showPerson = (p: PersonRef) =>
		show(t('hidden.personBack', { name: p.name || p.username }), hidden.unhide('person', p.username), () => hidden.hidePerson(p), () => !hidden.people.some((h) => h.username === p.username));
	const showPin = (p: Pin) => show(t('hidden.pictureBack'), hidden.unhide('pin', p.id), () => hidden.hidePin(p), () => !hidden.pins.some((h) => h.id === p.id));
	const titleOf = (p: Pin) => p.title.trim() || pinName(p);
</script>

<svelte:head><title>{t('place.hidden')}</title></svelte:head>

<Header title={t('place.hidden')} back sticky />
<main data-screen="settings-hidden" class="set">
	<p class="lead">{t('hidden.text')}</p>

	{#if hidden.people.length + hidden.pins.length === 0}
		<p class="empty">{t('hidden.empty')}</p>
	{/if}
	{#if hidden.people.length > 0}
		<h2>{t('count.people', { count: hidden.people.length })}</h2>
		{#each hidden.people as p (p.username)}
			<PersonRow person={p}>
				{#snippet end()}
					<IconButton name="close" size={20} label={t('hidden.stop', { name: p.name || p.username })} onclick={() => showPerson(p)} />
				{/snippet}
			</PersonRow>
		{/each}
	{/if}
	{#if hidden.pins.length > 0}
		<h2>{t('count.pins', { count: hidden.pins.length })}</h2>
		{#each hidden.pins.slice(0, most) as p (p.id)}
			<Row title={titleOf(p)} sub={p.author ? t('hidden.from', { name: p.author.name || p.author.username }) : null}>
				{#snippet lead()}
					<span class="thumb"><Picture set={p.image} color={p.color} width={44} quiet /></span>
				{/snippet}
				{#snippet end()}
					<IconButton name="close" size={20} label={t('hidden.stop', { name: titleOf(p) })} onclick={() => showPin(p)} />
				{/snippet}
			</Row>
		{/each}
		{#if hidden.pins.length > most}
			<div class="after"><Button wide onclick={() => (most += STEP)}>{t('hidden.more')}</Button></div>
		{/if}
	{/if}
</main>

<style>
	.thumb {
		position: relative;
		flex: none;
		width: 44px;
		height: 44px;
		border-radius: 6px;
		overflow: hidden;
	}
</style>
