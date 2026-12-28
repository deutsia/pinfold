<script lang="ts">
	import { untrack } from 'svelte';
	import { t } from '../i18n/index.svelte.ts';
	import { instanceOf, nameOf } from '../instance.ts';
	import { health } from '../instance-health.svelte.ts';
	import { Button } from '../ui/index.ts';
	import { app } from './app.svelte.ts';

	/**
	 * Says where pictures come from, but only while that is not Pinterest, and how it goes when it goes badly.
	 * `quiet`: something else on the screen says what is wrong and offers to try again.
	 */
	let { quiet = false, stays = $bindable(0) }: {
		quiet?: boolean;
		/** How much of the top of the screen it takes while the page scrolls. */
		stays?: number;
	} = $props();
	const base = $derived(instanceOf(app.route?.config));
	const failing = $derived(health.failing && !quiet);
	const text = $derived(failing ? 'instance.notLoading' : health.slow && !quiet ? 'instance.slowNow' : 'instance.through');
	let height = $state(0);

	$effect(() => (base ? untrack(health.line) : undefined));
	$effect(() => void (stays = base && failing ? height : 0));
</script>

{#if base}
	<div class={['through', { failing }]} bind:clientHeight={height}>
		<span role="status"><a class="type-small" href="/settings/instance"><bdi>{t(text, { name: nameOf(base) })}</bdi></a></span>
		{#if failing}<Button kind="quiet" busy={health.busy} onclick={health.retryPictures}>{t('all.tryAgain')}</Button>{/if}
	</div>
{/if}

<style>
	.through {
		display: flex;
		align-items: center;
		background: var(--ground);
	}
	/* The boxes further down are just as empty and leave the words to this line. */
	.failing {
		flex-wrap: wrap;
		position: sticky;
		top: var(--safe-top);
		z-index: calc(var(--layer-bar) - 1);
		padding-inline-end: calc(8px + var(--safe-end));
	}
	.failing :global(.button) {
		flex: none;
		margin-inline-start: calc(8px + var(--safe-start));
	}
	span {
		flex: 1 1 12rem;
		min-width: 0;
	}
	a {
		display: flex;
		align-items: center;
		min-height: 48px;
		padding-inline: calc(16px + var(--safe-start)) calc(16px + var(--safe-end));
		color: var(--ink-2);
		overflow-wrap: anywhere;
	}
	.failing a {
		padding-inline-end: 0;
	}
	bdi {
		text-decoration: underline;
		text-underline-offset: 3px;
	}
</style>
