<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { goto } from '$app/navigation';
	import { history } from '$lib/data/history.svelte.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { library } from '$lib/data/library.svelte.ts';
	import type { Collection } from '$lib/data/model.ts';
	import { BoardTile, Button, fitWords, Header, IconButton, notSaved, Row, State, toast } from '$lib/ui/index.ts';
	import { ALL, collectionHref, covers, pinCount, pinsOf } from './parts/local.ts';
	import { progressOf, progressText } from '../board/save-board.svelte.ts';
	import { lastBackup } from '../settings/files.ts';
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

	const viewed = $derived(
		settings.current.history === 'off' ? t('recent.off')
		: history.entries.length === 0 ? t('recent.on')
		: pinCount(history.entries.length)
	);

	async function rename(name: string) {
		if (!renaming) return true;
		const r = await library.renameCollection(renaming.id, name);
		if (!r.ok) toast(notSaved(r));
		return r.ok;
	}
	async function create(name: string) {
		const { result, id } = await library.createCollection(name);
		if (!result.ok) toast(notSaved(result));
		// Who closed the sheet meanwhile is doing something else.
		else if (naming) void goto(collectionHref(id));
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
		<div class="all">
			<BoardTile
				name={t('library.allSaved')}
				sub={pinCount(library.pins.length)}
				covers={covers(library.pins.slice(0, 3).map((s) => s.pin))}
				href="/library/{ALL}"
				wide
			/>
		</div>
		<div class="heading">
			<h2 class="type-section" {@attach fitWords(t('library.collections'))}>{t('library.collections')}</h2>
			<Button kind="quiet" icon="plus" onclick={() => (naming = true)}>{t('library.new')}</Button>
		</div>
		<ul class="tiles">
			{#each collections as c (c.id)}
				<li><BoardTile name={c.name} sub={count(c)} covers={covers(pinsOf(c))} href={collectionHref(c.id)} onmenu={() => (menu = c)} /></li>
			{/each}
		</ul>
	{/if}
	<div class="rows">
		<Row title={t('place.recent')} sub={viewed} href="/library/recent" />
		<Row title={t('place.backup')} sub={empty ? t('backup.bringBack') : lastBackup()} href="/import" />
	</div>
</main>

<NameSheet open={naming} title={t('library.new')} action={t('library.create')} onsave={create} onclose={() => (naming = false)} />
<CollectionMenu collection={menu} onclose={() => (menu = null)} onrename={(c) => (renaming = c)} ondelete={deleteCollection} />
<NameSheet open={renaming !== null} title={t('library.rename')} action={t('library.saveName')} name={renaming?.name} own={renaming?.id} onsave={rename} onclose={() => (renaming = null)} />

<style>
	.all,
	.tiles li {
		container: tile / inline-size;
	}
	.all {
		max-width: 28rem;
		padding: 8px 16px 0;
	}
	.heading {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 12px;
		/* The words of the button end where the pictures do. */
		padding-block: 20px 8px;
		padding-inline: 16px 8px;
	}
	.heading h2 {
		min-width: 0;
	}
	.heading :global(button) {
		margin-inline-start: -8px;
	}
	/* As many as the width gives room for. Large text leaves one. */
	.tiles {
		--cols: 2;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, max(6.4rem, (100% - 12px * (var(--cols) - 1)) / var(--cols) - 1px)), 1fr));
		gap: 20px 12px;
		padding-inline: 16px;
	}
	@media (min-width: 600px) {
		.tiles {
			--cols: 3;
		}
	}
	@media (min-width: 840px) {
		.tiles {
			--cols: 4;
		}
	}
	.rows {
		padding: 24px 16px 32px;
	}
</style>
