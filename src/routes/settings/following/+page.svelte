<script lang="ts">
	import { parsePinterestLink } from '$lib/api/urls.ts';
	import { followBoard, followPerson, follows, followTopic } from '$lib/data/follows.svelte.ts';
	import type { Follow } from '$lib/data/model.ts';
	import { Button, Field, Header, IconButton, PersonRow, Row, toast } from '$lib/ui/index.ts';
	import { count } from '../change.ts';

	const topics = $derived(follows.list.filter((f) => f.kind === 'topic'));
	const boards = $derived(follows.list.filter((f) => f.kind === 'board'));
	const people = $derived(follows.list.filter((f) => f.kind === 'person'));

	const NOT_STORED = 'Not changed. The phone could not store it.';
	const nameOf = (f: Follow) =>
		f.kind === 'topic' ? f.topic.name : f.kind === 'board' ? f.board.name || f.board.slug : f.person.name || f.person.username;

	let text = $state('');
	let error = $state<string | null>(null);
	let busy = $state(false);

	function wanted(value: string): Follow | string {
		const link = parsePinterestLink(value);
		switch (link?.kind) {
			case 'board':
				return followBoard({ id: null, name: link.slug.replaceAll('-', ' '), username: link.username, slug: link.slug });
			case 'profile':
				return followPerson({ username: link.username, name: '', avatar: null });
			case 'search':
				return followTopic({ id: null, name: link.query.slice(0, 100) });
			case 'pin':
			case 'short':
				return 'This link leads to a picture, or does not say where it leads. Use the link of a board or person.';
		}
		if (/^https?:\/\//i.test(value)) return 'Only links of boards and people on Pinterest work here.';
		return followTopic({ id: null, name: value.slice(0, 100).toWellFormed() });
	}

	async function add() {
		const value = text.trim();
		if (busy) return;
		if (value === '') return void (error = 'Type a topic, or paste a link.');
		const follow = wanted(value);
		if (typeof follow === 'string') return void (error = follow);
		if (follows.isFollowed(follow.key)) return void (error = 'You follow this already.');
		busy = true;
		const r = await follows.toggle(follow);
		busy = false;
		if (!r.ok) return void (error = NOT_STORED);
		text = '';
		toast(`Following ${nameOf(follow)}`);
	}

	async function remove(f: Follow) {
		const at = follows.list.findIndex((x) => x.key === f.key);
		const r = await follows.toggle(f);
		if (!r.ok) return toast(NOT_STORED);
		toast(`No longer following ${nameOf(f)}`, {
			label: 'Undo',
			run: async () => {
				if (follows.isFollowed(f.key)) return;
				// Back to its old place, between whatever is there now.
				const back = await follows.replaceAll(follows.list.toSpliced(at, 0, f));
				if (!back.ok) toast(NOT_STORED);
			}
		});
	}
</script>

{#snippet stop(f: Follow)}
	<IconButton name="close" size={20} label="Stop following {nameOf(f)}" onclick={() => remove(f)} />
{/snippet}

<svelte:head><title>Following</title></svelte:head>

<Header title="Following" back sticky />
<main data-screen="settings-following" class="set">
	<p class="lead">Your list is kept on this phone. Nobody is told that you follow them.</p>
	<div class="add"><form
		onsubmit={(e) => {
			e.preventDefault();
			void add();
		}}
	>
		<div class="field">
			<Field label="Topic, or link of a board or person" bind:value={text} {error} maxlength={500} oninput={() => (error = null)} onsubmit={add} />
		</div>
		<Button type="submit" {busy}>Follow</Button>
	</form></div>

	{#if follows.list.length === 0}
		<p class="empty">What you follow appears here and on Home.</p>
	{/if}
	{#if topics.length > 0}
		<h2>{count(topics.length, 'topic')}</h2>
		{#each topics as f (f.key)}
			<Row title={f.topic.name} href="/search/results?q={encodeURIComponent(f.topic.name)}" arrow={false}>
				{#snippet end()}{@render stop(f)}{/snippet}
			</Row>
		{/each}
	{/if}
	{#if boards.length > 0}
		<h2>{count(boards.length, 'board')}</h2>
		{#each boards as f (f.key)}
			<Row
				title={nameOf(f)}
				sub="by {f.board.username}"
				href="/board/{encodeURIComponent(f.board.username)}/{encodeURIComponent(f.board.slug)}"
				arrow={false}
			>
				{#snippet end()}{@render stop(f)}{/snippet}
			</Row>
		{/each}
	{/if}
	{#if people.length > 0}
		<h2>{count(people.length, 'person', 'people')}</h2>
		{#each people as f (f.key)}
			<PersonRow person={f.person}>
				{#snippet end()}{@render stop(f)}{/snippet}
			</PersonRow>
		{/each}
	{/if}
</main>

<style>
	form {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 8px;
		padding-block: 4px 8px;
	}
	.field {
		flex: 1 1 12rem;
		min-width: 0;
	}
	/* In line with the field, not with its label. */
	.add {
		container-type: inline-size;
	}
	form :global(button[type='submit']) {
		min-height: 56px;
	}
	@container (min-width: 19rem) {
		form :global(button[type='submit']) {
			margin-top: calc(1.25rem + 4px);
		}
	}
</style>
