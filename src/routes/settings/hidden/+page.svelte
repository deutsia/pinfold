<script lang="ts">
	import type { PersonRef, Pin } from '$lib/api/types.ts';
	import { hidden } from '$lib/data/hidden.svelte.ts';
	import type { SaveResult } from '$lib/data/model.ts';
	import { Button, Header, IconButton, PersonRow, Picture, pinName, Row, toast } from '$lib/ui/index.ts';
	import { count } from '../change.ts';

	const STEP = 50;
	let most = $state(STEP);

	async function show(name: string, unhide: Promise<SaveResult>, again: () => Promise<SaveResult>) {
		if (!(await unhide).ok) return toast('Not changed. The phone could not store it.');
		toast(`${name} can appear again`, {
			label: 'Undo',
			run: async () => {
				if (!(await again()).ok) toast('Not hidden. The phone could not store it.');
			}
		});
	}
	const showPerson = (p: PersonRef) =>
		show(p.name || p.username, hidden.unhide('person', p.username), () => hidden.hidePerson(p));
	const showPin = (p: Pin) => show('The picture', hidden.unhide('pin', p.id), () => hidden.hidePin(p));
	const titleOf = (p: Pin) => p.title.trim() || pinName(p);
</script>

<svelte:head><title>Hidden</title></svelte:head>

<Header title="Hidden" back sticky />
<main data-screen="settings-hidden" class="set">
	<p class="lead">These do not appear on Home, in searches or on boards. Your library is not filtered. Take something off this list to see it again.</p>

	{#if hidden.people.length + hidden.pins.length === 0}
		<p class="empty">Nothing is hidden. To hide something, hold a picture.</p>
	{/if}
	{#if hidden.people.length > 0}
		<h2>{count(hidden.people.length, 'person', 'people')}</h2>
		{#each hidden.people as p (p.username)}
			<PersonRow person={p}>
				{#snippet end()}
					<IconButton name="close" size={20} label="Stop hiding {p.name || p.username}" onclick={() => showPerson(p)} />
				{/snippet}
			</PersonRow>
		{/each}
	{/if}
	{#if hidden.pins.length > 0}
		<h2>{count(hidden.pins.length, 'picture')}</h2>
		{#each hidden.pins.slice(0, most) as p (p.id)}
			<Row title={titleOf(p)} sub={p.author ? `from ${p.author.name || p.author.username}` : null}>
				{#snippet lead()}
					<span class="thumb"><Picture set={p.image} color={p.color} width={44} quiet /></span>
				{/snippet}
				{#snippet end()}
					<IconButton name="close" size={20} label="Stop hiding {titleOf(p)}" onclick={() => showPin(p)} />
				{/snippet}
			</Row>
		{/each}
		{#if hidden.pins.length > most}
			<div class="after"><Button wide onclick={() => (most += STEP)}>Show more of the list</Button></div>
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
