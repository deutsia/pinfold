<script lang="ts">
	import { library } from '$lib/data/library.svelte.ts';
	import { BoardTile, Button, Header, IconButton, notSaved, Row, State, toast } from '$lib/ui/index.ts';
	import Gate from './parts/Gate.svelte';
	import { ALL, collectionHref, covers, pinCount, pinsOf } from './parts/local.ts';
	import NameSheet from './parts/NameSheet.svelte';

	let naming = $state(false);
	const collections = $derived(library.collections.toSorted((a, b) => b.updatedAt - a.updatedAt));
	const empty = $derived(library.pins.length === 0 && collections.length === 0);

	async function create(name: string) {
		const { result } = await library.createCollection(name);
		toast(result.ok ? `${name} is ready` : notSaved(result));
		return result.ok;
	}
</script>

<svelte:head><title>Library</title></svelte:head>

<Header title="Library">
	{#snippet actions()}
		{#if !empty}<IconButton name="search" label="Search the library" href="/library/search" />{/if}
		<IconButton name="settings" label="Open settings" href="/settings" />
	{/snippet}
</Header>
<main data-screen="library">
	<Gate>
		{#if empty}
			<State empty={{ text: 'Pictures you save appear here.', action: 'Find something', href: '/search' }} />
		{:else}
			<ul class="tiles">
				<li>
					<BoardTile
						name="All saved"
						sub={pinCount(library.pins.length)}
						covers={covers(library.pins.slice(0, 3).map((s) => s.pin))}
						href="/library/{ALL}"
					/>
				</li>
				{#each collections as c (c.id)}
					<li><BoardTile name={c.name} sub={pinCount(c.pinIds.length)} covers={covers(pinsOf(c))} href={collectionHref(c.id)} /></li>
				{/each}
			</ul>
		{/if}
		<div class="below">
			<Button wide onclick={() => (naming = true)}>New collection</Button>
			<div class="rows">
				<Row title="Recently viewed" href="/library/recent" />
				<Row title="Import" href="/import" />
			</div>
		</div>
	</Gate>
</main>

<NameSheet open={naming} title="New collection" action="Create" onsave={create} onclose={() => (naming = false)} />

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
	.below {
		padding: 24px 16px 32px;
	}
	.rows {
		margin-top: 16px;
	}
</style>
