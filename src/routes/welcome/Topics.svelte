<script lang="ts">
	import { startAtHome } from '$lib/app/moves.svelte.ts';
	import { followTopic, follows } from '$lib/data/follows.svelte.ts';
	import { TOPICS } from '$lib/data/topics.ts';
	import { Button, Icon, notSaved, toast } from '$lib/ui/index.ts';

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
	<p>Choose any. Home then shows pictures of them. You can change this at any time, and it stays on this phone.</p>
	<ul>
		{#each TOPICS as { name } (name)}
			<li>
				<button type="button" aria-pressed={chosen.has(name)} onclick={() => toggle(name)}>
					<span>{name}</span>
					{#if chosen.has(name)}<Icon name="check" size={20} />{/if}
				</button>
			</li>
		{/each}
	</ul>
	<div class="bar">
		<Button kind={chosen.size > 0 ? 'main' : 'plain'} wide {busy} onclick={go}>
			{chosen.size > 0 ? `Continue with ${chosen.size}` : 'Skip'}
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
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 9rem), 1fr));
		column-gap: 16px;
		margin-block: 16px 24px;
	}
	button {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		width: 100%;
		height: 100%;
		min-height: 48px;
		padding-block: 8px;
		border-bottom: 1px solid var(--line);
		text-align: start;
		cursor: pointer;
		transition: background-color 80ms linear;
	}
	button:active {
		background: var(--sunk);
	}
	button:focus-visible {
		outline-offset: -4px;
		border-radius: 10px;
	}
	span {
		display: block;
		min-width: 0;
	}
	span::first-letter {
		text-transform: uppercase;
	}
	button :global(svg) {
		color: var(--accent);
	}
	/* The same underline as an active tab. */
	[aria-pressed='true'] {
		font-weight: 600;
	}
	[aria-pressed='true']::after {
		content: '';
		position: absolute;
		inset: auto 0 -1px;
		height: 2px;
		border-radius: 2px;
		background: var(--accent);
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
