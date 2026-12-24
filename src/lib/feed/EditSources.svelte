<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import { followName, followTopic, follows, topicKey } from '../data/follows.svelte.ts';
	import type { Follow } from '../data/model.ts';
	import { topicFrom, topicTitle, TOPICS } from '../data/topics.ts';
	import { Button, Field, Icon, IconButton, notSaved, Row, Sheet, toast } from '../ui/index.ts';

	let { open, onclose }: { open: boolean; onclose: () => void } = $props();

	const LONGEST = 100;
	let text = $state('');
	const ideas = $derived(TOPICS.filter(({ name }) => !follows.isFollowed(topicKey(name))));

	const kindOf = (f: Follow) =>
		f.kind === 'topic' ? null : f.kind === 'board' ? t('home.boardBy', { name: `@${f.board.username}` }) : t('home.person', { name: `@${f.person.username}` });

	async function add(topic: { id: string | null; name: string }): Promise<boolean> {
		if (follows.isFollowed(topicKey(topic.name))) return true;
		const r = await follows.toggle(followTopic(topic));
		if (!r.ok) toast(notSaved(r));
		return r.ok;
	}

	async function addTyped() {
		const name = text.trim().replace(/\s+/g, ' ').slice(0, LONGEST);
		if (name === '') return;
		if (await add(topicFrom(name))) text = '';
	}

	async function remove(f: Follow) {
		const before = follows.list;
		const r = await follows.toggle(f);
		if (!r.ok) return toast(t('fail.notRemoved'));
		toast(t('home.removed', { name: followName(f) }), {
			label: t('all.undo'),
			run: async () => {
				// Back to its old place, without undoing what was added since.
				const now = follows.list.filter((x) => x.key !== f.key);
				const added = now.filter((x) => !before.some((b) => b.key === x.key));
				const kept = before.filter((b) => b.key === f.key || now.some((x) => x.key === b.key));
				const back = await follows.replaceAll([...kept, ...added]);
				if (!back.ok) toast(notSaved(back));
			}
		});
	}
</script>

<Sheet {open} title={t('home.editTitle')} {onclose}>
	<div class="add">
		<Field label={t('home.addTopic')} bind:value={text} onsubmit={addTyped} maxlength={LONGEST} />
		{#if text.trim() !== ''}<Button kind="main" onclick={addTyped}>{t('home.add')}</Button>{/if}
	</div>
	{#if follows.list.length > 0}
		<h3 class="type-label">{t('home.youFollow')}</h3>
		{#each follows.list as f (f.key)}
			<Row title={followName(f)} sub={kindOf(f)}>
				{#snippet end()}<span class="end"><IconButton name="close" size={18} label={t('home.remove', { name: followName(f) })} onclick={() => remove(f)} /></span>{/snippet}
			</Row>
		{/each}
	{/if}
	{#if ideas.length > 0}
		<h3 class="type-label">{t('home.ideas')}</h3>
		<ul>
			{#each ideas as topic (topic.name)}
				<li>
					<button type="button" class="type-body" aria-label={t('home.addNamed', { topic: topicTitle(topic.name) })} onclick={() => add(topic)}>
						<span class="name">{topicTitle(topic.name)}</span><Icon name="plus" size={18} />
					</button>
				</li>
			{/each}
		</ul>
	{/if}
	<p class="type-small">{t('home.note')}</p>
</Sheet>

<style>
	.add {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 8px;
	}
	.add > :global(.field) {
		flex: 1 1 12rem;
		min-width: 0;
	}
	.add > :global(.button) {
		min-height: 56px;
	}
	h3 {
		margin-top: 24px;
		padding-bottom: 4px;
	}
	.end {
		margin-inline-end: -16px;
	}
	ul {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 8.5rem), 1fr));
		column-gap: 24px;
	}
	li button {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		width: 100%;
		min-height: 52px;
		padding-block: 8px;
		text-align: start;
		border-bottom: 1px solid var(--line);
		cursor: pointer;
		transition: background-color 80ms linear;
	}
	li span {
		min-width: 0;
	}
	li button :global(svg) {
		color: var(--ink-2);
	}
	li button:active {
		background: var(--sunk);
	}
	li button:focus-visible {
		outline-offset: -4px;
		border-radius: 10px;
	}
	p {
		margin-top: 20px;
		color: var(--ink-2);
	}
	/* As on the welcome screen. */
	.name {
		display: block;
	}
</style>
