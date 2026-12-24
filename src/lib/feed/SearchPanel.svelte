<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import { tick } from 'svelte';
	import { searches } from '../data/searches.svelte.ts';
	import { settings, settingsTable } from '../data/settings.svelte.ts';
	import { topicTitle, topicWords } from '../data/topics.ts';
	import { Router } from '../native/index.ts';
	import { Button, IconButton, notSaved, Row, toast } from '../ui/index.ts';
	import { looksLikeAddress, pastedLink } from './links.ts';
	import { OnlineSuggestions } from './online.svelte.ts';
	import { openLink } from './search.ts';
	import { LOOK_AROUND, marked, suggestions } from './words.ts';

	/** What is shown under the search field: recent searches and subjects, or suggestions while typing. */
	let { text, onsearch }: { text: string; onsearch: (q: string) => void } = $props();

	const online = new OnlineSuggestions();
	const typed = $derived(text.trim());
	const link = $derived(pastedLink(typed));
	const on = $derived(settings.current.onlineSuggestions);
	const asks = $derived(on && !link && !looksLikeAddress(typed));
	const words = $derived(link ? [] : suggestions(typed, searches.list, asks ? online.words : []));

	let canAsk = $state(false);
	let recents = $state<HTMLElement>();
	/** Offered until the user has said yes or no, here or under Privacy. */
	const offerRecents = $derived(!settings.current.recentSearches && !settingsTable.isChosen('recentSearches'));

	async function keepRecents(recentSearches: boolean) {
		const r = await settings.set({ recentSearches });
		if (!r.ok) toast(notSaved(r));
		else if (recentSearches) toast(t('search.recentOn'));
	}

	$effect(() => {
		// An instance has no suggestions, so nothing is offered there.
		Router.getRoute().then((s) => (canAsk = s.caps.browse), () => {});
	});
	$effect(() => {
		if (asks) online.ask(typed);
		else online.clear();
	});
	$effect(() => () => online.stop());

	async function turnOn() {
		const r = await settings.set({ onlineSuggestions: true });
		if (!r.ok) return toast(notSaved(r));
		toast(t('search.onlineOn'), { label: t('all.turnOff'), run: () => settings.set({ onlineSuggestions: false }) });
	}

	async function decline() {
		const r = await settings.set({ suggestionsDeclined: true });
		if (!r.ok) toast(notSaved(r));
	}

	async function remove(q: string, i: number) {
		const r = await searches.remove(q);
		if (!r.ok) return toast(t('fail.notRemoved'));
		await tick();
		const buttons = recents?.querySelectorAll<HTMLElement>('.icon-button');
		buttons?.[Math.min(i, buttons.length - 1)]?.focus({ preventScroll: true });
	}

	async function clear() {
		const before = searches.list;
		const r = await searches.clear();
		if (!r.ok) return toast(t('fail.notCleared'));
		toast(t('search.cleared'), {
			label: t('all.undo'),
			run: async () => {
				for (const q of before.toReversed()) await searches.add(q);
			}
		});
	}
</script>

{#if typed === ''}
	{#if searches.list.length > 0}
		<section bind:this={recents}>
			<div class="head">
				<h2 class="type-section">{t('search.recent')}</h2>
				<Button kind="quiet" onclick={clear}>{t('search.clear')}</Button>
			</div>
			{#each searches.list as q, i (q)}
				<Row title={q} onclick={() => onsearch(q)}>
					{#snippet end()}<span class="end"><IconButton name="close" size={18} label={t('home.remove', { name: q })} onclick={() => remove(q, i)} /></span>{/snippet}
				</Row>
			{/each}
		</section>
	{/if}
	<section>
		<h2 class="type-section">{t('search.lookAround')}</h2>
		<ul>
			{#each LOOK_AROUND as { name } (name)}
				<li><button type="button" class="type-body" onclick={() => onsearch(topicWords(name))}>{topicTitle(name)}</button></li>
			{/each}
		</ul>
	</section>
	{#if offerRecents}
		<div class="offer">
			<p class="type-label">{t('search.offerRecent')}</p>
			<p class="type-small">{t('search.offerRecentText')}</p>
			<div>
				<Button onclick={() => keepRecents(true)}>{t('all.turnOn')}</Button>
				<Button kind="quiet" onclick={() => keepRecents(false)}>{t('all.notNow')}</Button>
			</div>
		</div>
	{/if}
{:else if link}
	<section>
		<h2 class="only-spoken">{t('search.link')}</h2>
		<Row title={link.title} sub={link.sub} icon={link.kind === 'short' ? 'search' : 'open-out'} arrow onclick={() => openLink(link)} />
	</section>
{:else}
	<section>
		<h2 class="type-section">{t('search.suggestions')}</h2>
		{#each words as w (w)}
			<Row title={w} icon="search" onclick={() => onsearch(w)}>
				{#snippet words()}<bdi>{#each marked(w, typed) as p, i (i)}{#if p.strong}<b>{p.text}</b>{:else}{p.text}{/if}{/each}</bdi>{/snippet}
			</Row>
		{:else}
			<Row title={t('search.for', { words: typed })} icon="search" onclick={() => onsearch(typed)} />
		{/each}
	</section>
	{#if !on && canAsk && !settings.current.suggestionsDeclined}
		<div class="offer">
			<p class="type-label">{t('search.offerOnline')}</p>
			<p class="type-small">{t('search.offerOnlineText')}</p>
			<div>
				<Button onclick={turnOn}>{t('all.turnOn')}</Button>
				<Button kind="quiet" onclick={decline}>{t('all.notNow')}</Button>
			</div>
		</div>
	{/if}
{/if}

<style>
	section {
		padding-top: 16px;
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.head :global(.button) {
		margin-inline-end: -8px;
	}
	h2 {
		padding-block: 8px;
	}
	.end {
		margin-inline-end: -16px;
	}
	b {
		font-weight: 650;
	}
	ul {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 8.5rem), 1fr));
		column-gap: 24px;
	}
	li button {
		width: 100%;
		min-height: 56px;
		padding-block: 8px;
		text-align: start;
		border-bottom: 1px solid var(--line);
		cursor: pointer;
		transition: background-color 80ms linear;
	}
	li button:active {
		background: var(--sunk);
	}
	li button:focus-visible {
		outline-offset: -4px;
		border-radius: 10px;
	}
	.offer {
		margin-top: 24px;
		padding: 14px 16px 8px;
		border-radius: 10px;
		background: var(--sunk);
	}
	.offer .type-small {
		margin-top: 4px;
		color: var(--ink-2);
	}
	.offer div {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 12px;
	}
</style>
