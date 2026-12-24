<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { goto } from '$app/navigation';
	import { begin } from '$lib/app/index.ts';
	import { ART, ROSE } from '$lib/ui/art.ts';
	import { Button, Print } from '$lib/ui/index.ts';

	/** Three columns, as on Home. Names of drawings, and how high each one is for its width. */
	const WALL: [name: string, height: number][][] = [
		[['outfits', 1.1], ['nature', 1.3], ['baking', 1], ['drawing', 1.2]],
		[['architecture', 1.2], ['rose', 1.28], ['travel', 1.2], ['animals', 1.1]],
		[['gardening', 1.3], ['recipes', 0.95], ['ceramics', 1.3], ['photography', 1]]
	];

	let busy = $state(false);
	let problem = $state<string | null>(null);

	async function start() {
		busy = true;
		problem = null;
		const r = await begin();
		busy = false;
		if (r.ok) return goto('/welcome?step=topics');
		problem = t(r.reason === 'full' ? 'welcome.full' : 'welcome.failed');
	}
</script>

<main data-screen="welcome">
	<div class="wall" aria-hidden="true">
		{#each WALL as column, c (c)}
			<div>
				{#each column as [name, height] (name)}
					<span class="tile" style:aspect-ratio="1 / {height}"><Print art={ART[name] ?? ROSE} folded={name === 'rose'} /></span>
				{/each}
			</div>
		{/each}
	</div>
	<div class="words">
		<h1>{t('welcome.title')}</h1>
		<p class="type-small unofficial">{t('welcome.unofficial')}</p>
		<p>{t('welcome.text')}</p>
		{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
		<Button kind="main" wide {busy} onclick={start}>{t('welcome.start')}</Button>
	</div>
</main>

<style>
	main {
		display: flex;
		flex-direction: column;
		min-height: 100dvh;
		max-width: 40rem;
		margin-inline: auto;
		padding-top: var(--safe-top);
	}
	/* From right to left, the wall's edge would make the page wider than the screen. */
	@media (max-width: 40rem) {
		main {
			overflow-x: clip;
		}
	}
	/* Takes what the words leave, and runs off the edges like a wall that goes on. */
	.wall {
		flex: 1 1 0;
		min-height: 112px;
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 8px;
		margin-inline: -28px;
		overflow: hidden;
		contain: size;
	}
	.wall div {
		display: grid;
		align-content: start;
		gap: 8px;
	}
	.wall div:nth-child(1) {
		margin-top: -56px;
	}
	.wall div:nth-child(2) {
		margin-top: -88px;
	}
	.wall div:nth-child(3) {
		margin-top: -24px;
	}
	.tile {
		display: grid;
		--fold: 28px;
		--fold-wait: 400ms;
	}
	.words {
		padding: 28px calc(16px + var(--safe-right)) calc(16px + var(--safe-bottom)) calc(16px + var(--safe-left));
	}
	h1 {
		/* So that the button stays in view at 200% text. */
		font-size: min(2.25rem, 54px);
		line-height: calc(1.12 * var(--tall));
		font-weight: 650;
		letter-spacing: calc(-0.025em * var(--tight));
		text-wrap: balance;
	}
	/* These have no spaces, and balancing would break inside a word. */
	:global(:root:is(:lang(zh), :lang(my))) h1 {
		text-wrap: wrap;
	}
	p {
		margin-block: 12px 24px;
		color: var(--ink-2);
	}
	.unofficial {
		margin-block: 8px 0;
	}
	.problem {
		margin-top: -8px;
		color: var(--danger);
	}
</style>
