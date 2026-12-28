<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { goto } from '$app/navigation';
	import { history } from '$lib/data/history.svelte.ts';
	import { library } from '$lib/data/library.svelte.ts';
	import type { Collection } from '$lib/data/model.ts';
	import { BoardTile, Header, Icon, IconButton, notSaved, Row, State, toast } from '$lib/ui/index.ts';
	import { ALL, collectionHref, covers, pinCount, pinsOf } from './parts/local.ts';
	import { progressOf, progressText } from '../board/save-board.svelte.ts';
	import CollectionMenu from './parts/CollectionMenu.svelte';
	import { deleteCollection } from './parts/jobs.ts';
	import NameSheet from './parts/NameSheet.svelte';

	let naming = $state(false);
	let menu = $state.raw<Collection | null>(null);
	let renaming = $state.raw<Collection | null>(null);
	/** The newest first. They stay in their places when something is added. */
	const collections = $derived(library.collections.toSorted((a, b) => b.createdAt - a.createdAt));
	const count = (c: Collection) => {
		const progress = progressOf(c);
		return progress ? progressText(progress) : pinCount(c.pinIds.length);
	};
	const empty = $derived(library.pins.length === 0 && collections.length === 0);

	async function rename(name: string) {
		if (!renaming) return true;
		const r = await library.renameCollection(renaming.id, name);
		if (!r.ok) toast(notSaved(r));
		return r.ok;
	}
	async function create(name: string) {
		const { result, id } = await library.createCollection(name);
		if (result.ok) void goto(collectionHref(id));
		else toast(notSaved(result));
		return result.ok;
	}
</script>

<svelte:head><title>{t('place.library')}</title></svelte:head>

<Header title={t('place.library')}>
	{#snippet actions()}
		{#if !empty}<IconButton name="search" label={t('place.searchLibrary')} href="/library/search" />{/if}
		<IconButton name="settings" label={t('all.openSettings')} href="/settings" />
	{/snippet}
</Header>
<main data-screen="library">
	{#if empty}
		<State empty={{ text: t('library.empty'), print: true, action: t('library.find'), href: '/search' }} />
	{:else}
		<ul class="tiles">
			<li>
				<BoardTile
					name={t('library.allSaved')}
					sub={pinCount(library.pins.length)}
					covers={covers(library.pins.slice(0, 3).map((s) => s.pin))}
					href="/library/{ALL}"
				/>
			</li>
			<li>
				<button type="button" onclick={() => (naming = true)}>
					<span class="plus"><Icon name="plus" size={28} /></span>
					<span class="type-label block">{t('library.new')}</span>
				</button>
			</li>
			{#each collections as c (c.id)}
				<li><BoardTile name={c.name} sub={count(c)} covers={covers(pinsOf(c))} href={collectionHref(c.id)} onmenu={() => (menu = c)} /></li>
			{/each}
		</ul>
	{/if}
	<div class="rows">
		{#if !empty || history.entries.length > 0}<Row title={t('place.recent')} href="/library/recent" />{/if}
		<Row title={t('place.import')} href="/import" />
	</div>
</main>

<NameSheet open={naming} title={t('library.new')} action={t('library.create')} onsave={create} onclose={() => (naming = false)} />
<CollectionMenu collection={menu} onclose={() => (menu = null)} onrename={(c) => (renaming = c)} ondelete={deleteCollection} />
<NameSheet open={renaming !== null} title={t('library.rename')} action={t('library.saveName')} name={renaming?.name} own={renaming?.id} onsave={rename} onclose={() => (renaming = null)} />

<style>
	.tiles {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 20px 12px;
		padding: 8px 16px 0;
	}
	@media (min-width: 600px) {
		.tiles {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
	@media (min-width: 840px) {
		.tiles {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}
	button {
		display: block;
		width: 100%;
		text-align: start;
		border-radius: 6px;
		cursor: pointer;
	}
	button:active {
		opacity: 0.75;
	}
	/* As large as the pictures of a collection. */
	.plus {
		display: grid;
		place-items: center;
		aspect-ratio: 158 / 128;
		margin-bottom: 8px;
		border-radius: 6px;
		background: var(--sunk);
		color: var(--ink-2);
	}
	.rows {
		padding: 24px 16px 32px;
	}
</style>
