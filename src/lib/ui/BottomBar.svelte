<script lang="ts" module>
	export type Place = 'home' | 'search' | 'library';
</script>

<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import { fitWords } from './fit-words.ts';
	import Icon from './Icon.svelte';

	/** onselect is also called for the active place: go to its root, then to the top. */
	let { active, onselect }: { active: Place; onselect: (place: Place) => void } = $props();

	const places: { key: Place; label: string }[] = $derived([
		{ key: 'home', label: t('place.home') },
		{ key: 'search', label: t('place.search') },
		{ key: 'library', label: t('place.library') }
	]);
	let height = $state(0);

	$effect(() => {
		const root = document.documentElement;
		root.style.setProperty('--bar-height', `${height}px`);
		return () => root.style.removeProperty('--bar-height');
	});
</script>

<div class="space" style:height="{height}px"></div>
<nav aria-label={t('place.main')} bind:offsetHeight={height}>
	{#each places as p (p.key)}
		<button type="button" aria-current={p.key === active ? 'page' : undefined} onclick={() => onselect(p.key)}>
			<Icon name={p.key} />
			<span class="type-tiny" {@attach fitWords(p.label)}>{p.label}</span>
		</button>
	{/each}
</nav>

<style>
	nav {
		position: fixed;
		inset: auto 0 0;
		z-index: var(--layer-bar);
		display: flex;
		padding: 0 var(--safe-right) var(--safe-bottom) var(--safe-left);
		background: var(--ground);
		border-top: 1px solid var(--line);
	}
	button {
		flex: 1;
		min-width: 0;
		min-height: 64px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		color: var(--ink-2);
		cursor: pointer;
	}
	button:active {
		background: var(--sunk);
	}
	button:focus-visible {
		outline-offset: -4px;
		border-radius: 10px;
	}
	span {
		max-width: 100%;
		/* One line each, also at 200% text. */
		font-size: min(0.8125rem, 22px);
		line-height: calc(1.25 * var(--tall));
		font-weight: 550;
	}
	[aria-current] {
		color: var(--ink);
	}
	[aria-current] span {
		font-weight: 650;
	}
	[aria-current] :global(svg) {
		color: var(--accent);
	}
	/* Sideways there is little height. */
	@media (max-height: 480px) {
		button {
			min-height: 48px;
			flex-direction: row;
			gap: 10px;
		}
	}
</style>
