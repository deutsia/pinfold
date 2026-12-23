<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { searchBoards, searchPeople, searchPins, type Board, type Page, type Pin, type Profile } from '../api/index.ts';
	import { leftOut, loadScreen, pagedList, type LeftOut } from '../list/index.ts';
	import { BoardTile, Button, PersonRow, PinGrid } from '../ui/index.ts';
	import ItemList from './ItemList.svelte';
	import { passBoard, passPerson } from '../passed.ts';
	import { boardPath, personPath, type SearchType } from '../paths.ts';
	import { fewerWords } from './words.ts';

	/** One kind of results for one search. Mounted anew for another. */
	let props: { q: string; type: SearchType; screenKey: string; onsearch: (q: string) => void } = $props();
	const { q, type, screenKey } = untrack(() => ({ ...props }));

	type Person = Profile & { id: string };
	type Load<T> = (cursor: string | null, signal: AbortSignal) => Promise<Page<T>>;
	const make = <T extends { id: string }>(load: Load<T>, leaveOut?: (item: T) => LeftOut | null) =>
		pagedList<T>({ load, leaveOut, initial: loadScreen<T>(screenKey) });

	const boards = type === 'boards' ? make<Board>((cursor, signal) => searchBoards(q, { cursor, signal })) : null;
	const people = type === 'people'
		? make<Person>(async (cursor, signal) => {
				const { items, next } = await searchPeople(q, { cursor, signal });
				return { items: items.map((p) => ({ ...p, id: p.username })), next };
			})
		: null;
	const pins = boards || people
		? null
		: make<Pin>((cursor, signal) => searchPins(q, { cursor, signal, videosOnly: type === 'videos' }), leftOut);
	const list = pins ?? boards ?? people;
	onDestroy(() => list?.dispose());

	const nothing = $derived(!!list && list.phase === 'end' && list.items.length === 0 && Object.values(list.leftOut).every((n) => n === 0));
	const shorter = fewerWords(q);
	const empty = `${{ pins: 'Nothing', videos: 'No videos', boards: 'No boards', people: 'No people' }[type]} for “${q}”.`;
	const count = (n: number, one: string, many: string) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
	const boardSub = (b: Board) =>
		[b.pinCount > 0 ? count(b.pinCount, 'pin', 'pins') : '', b.owner?.name || b.username].filter(Boolean).join(', ');
	const personSub = (p: Profile) =>
		`@${p.username}${p.followers > 0 ? `, ${count(p.followers, 'follower', 'followers')}` : ''}`;
</script>

{#if pins}
	<PinGrid list={pins} {screenKey} empty={{ text: empty }} label="Results" />
{:else if boards}
	<ItemList list={boards} {screenKey} {empty} label="Boards" tiles>
		{#snippet item(b)}
			<BoardTile name={b.name} sub={boardSub(b)} covers={b.covers.map((image) => ({ image }))} href={boardPath(b)} onclick={() => passBoard(b)} />
		{/snippet}
	</ItemList>
{:else if people}
	<ItemList list={people} {screenKey} {empty} label="People">
		{#snippet item(p)}<PersonRow person={p} sub={personSub(p)} href={personPath(p.username)} onclick={() => passPerson(p)} />{/snippet}
	</ItemList>
{/if}

{#if nothing}
	<div class="less">
		{#if shorter.length > 0}
			<p>Try fewer words:</p>
			<div>
				{#each shorter as w (w)}<Button onclick={() => props.onsearch(w)}>{w}</Button>{/each}
			</div>
		{:else}
			<p>Try another word.</p>
		{/if}
	</div>
{/if}

<style>
	.less {
		margin-top: -24px;
		padding: 0 16px 32px;
		color: var(--ink-2);
	}
	.less div {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 12px;
	}
</style>
