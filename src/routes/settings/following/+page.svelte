<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { t } from '$lib/i18n/index.svelte.ts';
	import type { Pin } from '$lib/api/types.ts';
	import { app } from '$lib/app/index.ts';
	import { boardPath, personPath, resultsPath } from '$lib/paths.ts';
	import { followName, follows, followTopic, topicKey } from '$lib/data/follows.svelte.ts';
	import type { Follow } from '$lib/data/model.ts';
	import { TOPICS, topicWords } from '$lib/data/topics.ts';
	import { instanceOf } from '$lib/instance.ts';
	import { feed } from '$lib/feed/feed.svelte.ts';
	import { typedFollow } from '$lib/feed/typed-follow.ts';
	import { ART, type Drawing } from '$lib/ui/art.ts';
	import { askTurnOff, Button, describe, Field, FollowButton, Header, PersonRow, Print, Row, Thumb, toast, toggleFollow, TopicTile } from '$lib/ui/index.ts';

	// Not reactive: the rows before this change.
	let before = follows.list;
	/** What is followed, in its order. After Unfollow a row stays below the one it was below, to follow again. */
	const rows = $derived.by(() => {
		const all = [...follows.list];
		before.forEach((f, i) => {
			if (!follows.isFollowed(f.key)) all.splice(all.findIndex((a) => a.key === before[i - 1]?.key) + 1, 0, f);
		});
		return (before = all);
	});
	/** They stay while the page is open, so that nothing moves away from under the finger. */
	const ideas = TOPICS.filter(({ name }) => !follows.isFollowed(topicKey(name)));

	let text = $state('');
	let problem = $state<string | null>(null);
	/** The picture that the link leads to. */
	let pin = $state<string | null>(null);
	/** What was typed works once the instance is off. */
	let needsOff = $state(false);
	let busy = $state(false);
	let here = true;
	onMount(() => () => (here = false));

	function forget() {
		problem = pin = null;
		needsOff = false;
	}

	/** Also ends as promised when the page was left meanwhile. */
	async function add() {
		if (busy) return;
		busy = true;
		forget();
		const asked = text;
		const found = await typedFollow(asked);
		if ('follow' in found) {
			if ((await toggleFollow(found.follow)) && text === asked) text = '';
		} else if (!here || text !== asked) {
			toast(found.problem);
		} else {
			problem = found.problem;
			pin = found.pin ?? null;
			needsOff = !!found.off;
		}
		busy = false;
	}

	/** The new row above pushes the topics down. The one that was tapped stays where it is. */
	async function toggle(e: Event, follow: Follow) {
		const tile = e.currentTarget as HTMLElement;
		const top = tile.getBoundingClientRect().top;
		await toggleFollow(follow, false, rows);
		await tick();
		scrollBy({ top: tile.getBoundingClientRect().top - top, behavior: 'instant' });
	}

	/** An instance can only search, and topics are searched for. */
	const paused = (f: Follow) => f.kind !== 'topic' && instanceOf(app.route?.config) !== null;
	function about(f: Follow): string {
		if (!follows.isFollowed(f.key)) return t('follow.notNow');
		if (paused(f)) return t('follow.paused');
		const error = feed.failures.get(f.key);
		if (error) return describe(error.kind).short;
		if (f.kind === 'topic') return t('home.topic');
		return f.kind === 'board' ? t('home.boardBy', { name: `@${f.board.username}` }) : t('home.person', { name: `@${f.person.username}` });
	}
	const artOf = (f: Follow) => (f.kind === 'topic' ? ART[f.topic.name.toLowerCase()] : undefined);
	const problemOf = (f: Follow) => follows.isFollowed(f.key) && !paused(f) && feed.failures.has(f.key);
</script>

{#snippet picture(f: Follow, art?: Drawing, pin?: Pin)}
	<span class="picture type-label" aria-hidden="true">
		{#if art}<Print {art} />{:else if pin}<Thumb {pin} size={44} />{:else}{Array.from(followName(f))[0]?.toUpperCase()}{/if}
	</span>
{/snippet}

<svelte:head><title>{t('place.following')}</title></svelte:head>

<Header title={t('place.following')} back sticky />
<main data-screen="settings-following" class="set">
	<p class="lead">{t('follow.text')}</p>
	<div class="add"><form
		onsubmit={(e) => {
			e.preventDefault();
			void add();
		}}
	>
		<div class="field">
			<Field label={t('follow.field')} bind:value={text} error={problem} maxlength={500} oninput={forget} onsubmit={add} />
			{#if pin}<div class="open"><Button href="/pin/{encodeURIComponent(pin)}">{t('follow.openPicture')}</Button></div>{/if}
			{#if needsOff}<div class="open"><Button onclick={() => askTurnOff(add)}>{t('instance.turnOff')}</Button></div>{/if}
		</div>
		<Button type="submit" {busy}>{t('board.follow')}</Button>
	</form></div>

	{#each rows as f (f.key)}
		<div class={{ gone: !follows.isFollowed(f.key) }}>
			{#if f.kind === 'person'}
				<PersonRow person={f.person} sub={about(f)} problem={problemOf(f)} href={personPath(f.person.username)}>
					{#snippet end()}<FollowButton follow={f} kind="list" order={rows} />{/snippet}
				</PersonRow>
			{:else}
				<Row
					title={followName(f)}
					sub={about(f)}
					problem={problemOf(f)}
					href={f.kind === 'board' ? boardPath(f.board) : resultsPath(topicWords(f.topic.name))}
					arrow={false}
				>
					{#snippet lead()}
						{@render picture(f, artOf(f), feed.pictureOf(f.key))}
					{/snippet}
					{#snippet end()}<FollowButton follow={f} kind="list" order={rows} />{/snippet}
				</Row>
			{/if}
		</div>
	{/each}

	{#if ideas.length > 0}
		<h2>{t('follow.topics')}</h2>
		<ul>
			{#each ideas as topic (topic.name)}
				<li><TopicTile name={topic.name} chosen={follows.isFollowed(topicKey(topic.name))} onclick={(e) => toggle(e, followTopic(topic))} /></li>
			{/each}
		</ul>
	{/if}
</main>

<style>
	/* The browser would move the page as well when a row is added. */
	main {
		overflow-anchor: none;
	}
	form {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 8px;
		padding-block: 4px 8px;
	}
	.field {
		flex: 1 1 10rem;
		min-width: 0;
	}
	.open {
		margin-top: 8px;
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
			margin-top: calc(1.25rem * var(--tall) + 4px);
		}
	}
	.picture {
		flex: none;
		display: grid;
		width: 44px;
		height: 44px;
		border-radius: 6px;
		overflow: hidden;
		background: var(--sunk);
		color: var(--ink-2);
		text-align: center;
		align-items: center;
	}
	/* With large text the button goes below the name instead of breaking it. */
	main :global(.row) {
		flex-wrap: wrap;
	}
	main :global(.row > .main) {
		flex-basis: calc(74px + 6rem);
	}
	main :global(.row > .list) {
		margin-inline-start: auto;
	}
	.gone :global(.title) {
		color: var(--ink-2);
	}
	.gone :global(:is(.picture, .face)) {
		opacity: 0.5;
	}
	ul {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(calc(50% - 4px), max(96px, 5.6rem)), 1fr));
		gap: 12px 8px;
		margin-top: 8px;
	}
</style>
