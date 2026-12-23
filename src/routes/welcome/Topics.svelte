<script lang="ts">
	import { startAtHome } from '$lib/app/moves.svelte.ts';
	import { followTopic, follows } from '$lib/data/follows.svelte.ts';
	import { TOPICS } from '$lib/data/topics.ts';
	import { Button, notSaved, toast } from '$lib/ui/index.ts';
	import { ART } from './art.ts';
	import Print from './Print.svelte';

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
			const picked = TOPICS.filter((t) => chosen.has(t.name)).map((t) => followTopic(t));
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
	<h1 class="type-title">What do you like?</h1>
	<p>Pick a few, and Home fills up with them. You can always change them later.</p>
	<ul>
		{#each TOPICS as { name } (name)}
			<li>
				<button type="button" aria-pressed={chosen.has(name)} onclick={() => toggle(name)}>
					<span class="art"><Print art={ART[name]} folded={chosen.has(name)} check /></span>
					<span class="name type-small">{name}</span>
				</button>
			</li>
		{/each}
	</ul>
	<div class="bar">
		<Button kind={chosen.size > 0 ? 'main' : 'plain'} wide {busy} onclick={go}>
			{chosen.size > 0 ? `Continue with ${chosen.size}` : 'Skip for now'}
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
	button {
		width: 100%;
		height: 100%;
		display: flex;
		flex-direction: column;
		text-align: start;
		border-radius: 6px;
		cursor: pointer;
	}
	.art {
		display: grid;
		aspect-ratio: 1;
		--fold: 34px;
	}
	button:active .art {
		opacity: 0.85;
	}
	.name {
		display: block;
		min-width: 0;
		padding-block: 6px 4px;
		hyphens: auto;
	}
	.name::first-letter {
		text-transform: uppercase;
	}
	[aria-pressed='true'] .name {
		font-weight: 650;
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
