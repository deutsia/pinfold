<script lang="ts">
	import { facts, t } from '../i18n/index.svelte.ts';
	import { onDestroy, untrack } from 'svelte';
	import { searchBoards, searchPeople, searchPins, type Board, type Page, type Pin, type Profile } from '../api/index.ts';
	import { whenAskedAgain } from '../app/index.ts';
	import { leftOut, loadScreen, pagedList, retryFailed, type LeftOut } from '../list/index.ts';
	import { BoardTile, Button, PersonRow, PinGrid } from '../ui/index.ts';
	import ItemList from './ItemList.svelte';
	import { boardKey, follows, personKey } from '../data/follows.svelte.ts';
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
	whenAskedAgain(() => list && retryFailed(list));

	const nothing = $derived(!!list && list.phase === 'end' && list.items.length === 0 && Object.values(list.leftOut).every((n) => n === 0));
	const shorter = fewerWords(q);
	const NOTHING = { pins: 'search.noPictures', videos: 'search.noVideos', boards: 'search.noBoards', people: 'search.noPeople' } as const;
	const empty = $derived(t(NOTHING[type], { words: q }));
	const inOne = (...parts: string[]) => facts(parts.filter(Boolean));
	const isOn = (key: string) => (follows.isFollowed(key) ? t('board.following') : '');
	const boardSub = (b: Board) => inOne(isOn(boardKey(b.username, b.slug)), b.pinCount > 0 ? t('count.pins', { count: b.pinCount }) : '', b.owner?.name || b.username);
	const personSub = (p: Profile) => inOne(isOn(personKey(p.username)), `@${p.username}`, p.followers > 0 ? t('count.followers', { count: p.followers }) : '');
</script>

{#if pins}
	<PinGrid list={pins} {screenKey} empty={{ text: empty }} label={t('place.results')} />
{:else if boards}
	<ItemList list={boards} {screenKey} {empty} label={t('search.boards')} tiles>
		{#snippet item(b)}
			<BoardTile name={b.name} sub={boardSub(b)} covers={b.covers.map((image) => ({ image }))} href={boardPath(b)} onclick={() => passBoard(b)} />
		{/snippet}
	</ItemList>
{:else if people}
	<ItemList list={people} {screenKey} {empty} label={t('search.people')}>
		{#snippet item(p)}<PersonRow person={p} sub={personSub(p)} href={personPath(p.username)} onclick={() => passPerson(p)} />{/snippet}
	</ItemList>
{/if}

{#if nothing}
	<div class="less">
		{#if shorter.length > 0}
			<p>{t('search.fewerWords')}</p>
			<div>
				{#each shorter as w (w)}<Button onclick={() => props.onsearch(w)}><bdi>{w}</bdi></Button>{/each}
			</div>
		{:else}
			<p>{t('search.otherWord')}</p>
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
