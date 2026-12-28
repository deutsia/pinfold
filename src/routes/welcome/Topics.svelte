<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { startAtHome } from '$lib/app/moves.svelte.ts';
	import { followTopic, follows } from '$lib/data/follows.svelte.ts';
	import { TOPICS } from '$lib/data/topics.ts';
	import { Button, fitWords, notSaved, toast, TopicTile } from '$lib/ui/index.ts';

	let chosen = $state.raw<ReadonlySet<string>>(new Set());
	let busy = $state(false);

	function toggle(name: string) {
		const next = new Set(chosen);
		if (!next.delete(name)) next.add(name);
		chosen = next;
	}

	async function go() {
		busy = true;
		if (chosen.size > 0) {
			const picked = TOPICS.filter(({ name }) => chosen.has(name)).map((topic) => followTopic(topic));
			const r = await follows.replaceAll([...follows.list, ...picked]);
			if (!r.ok) {
				busy = false;
				toast(notSaved(r));
				return;
			}
		}
		await startAtHome();
	}
</script>

<main data-screen="welcome-topics">
	<h1 class="type-title" {@attach fitWords(t('welcome.topics'))}>{t('welcome.topics')}</h1>
	<p>{t('welcome.topicsText')}</p>
	<ul>
		{#each TOPICS as { name } (name)}
			<li><TopicTile {name} chosen={chosen.has(name)} onclick={() => toggle(name)} /></li>
		{/each}
	</ul>
	<div class="bar">
		<Button kind={chosen.size > 0 ? 'main' : 'plain'} wide {busy} onclick={go}>
			{chosen.size > 0 ? t('welcome.go', { count: chosen.size }) : t('welcome.skip')}
		</Button>
	</div>
</main>

<style>
	main {
		display: flex;
		flex-direction: column;
		min-height: 100dvh;
		padding: calc(32px + var(--safe-top)) calc(16px + var(--safe-right)) 0 calc(16px + var(--safe-left));
	}
	p {
		margin-top: 8px;
		max-width: 32rem;
		color: var(--ink-2);
	}
	ul {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(calc(50% - 4px), max(96px, 5.6rem)), 1fr));
		gap: 12px 8px;
		margin-block: 20px 24px;
	}
	.bar {
		position: sticky;
		bottom: 0;
		margin: auto calc(-16px - var(--safe-right)) 0 calc(-16px - var(--safe-left));
		padding: 12px calc(16px + var(--safe-right)) calc(12px + var(--safe-bottom)) calc(16px + var(--safe-left));
		border-top: 1px solid var(--line);
		background: var(--ground);
	}
</style>
