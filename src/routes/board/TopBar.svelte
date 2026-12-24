<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import type { Snippet } from 'svelte';
	import { IconButton } from '$lib/ui/index.ts';

	/** Shows the name only once the heading `after` has scrolled under it. */
	let { name, after, actions }: { name: string; after?: HTMLElement; actions?: Snippet } = $props();

	let bar: HTMLElement;
	let passed = $state(false);

	$effect(() => {
		if (!after) {
			passed = false;
			return;
		}
		const watcher = new IntersectionObserver(
			([e]) => (passed = !e.isIntersecting && e.boundingClientRect.top < bar.offsetHeight),
			{ rootMargin: `-${bar.offsetHeight}px 0px 0px` }
		);
		watcher.observe(after);
		return () => watcher.disconnect();
	});
</script>

<header bind:this={bar}>
	<IconButton name="back" label={t('all.goBack')} onclick={() => window.history.back()} />
	<span class={['name type-section', { passed }]} aria-hidden="true"><bdi>{name}</bdi></span>
	{@render actions?.()}
</header>

<style>
	header {
		position: sticky;
		top: 0;
		z-index: var(--layer-bar);
		display: flex;
		align-items: center;
		min-height: calc(64px + var(--safe-top));
		padding: var(--safe-top) calc(4px + var(--safe-right)) 0 calc(4px + var(--safe-left));
		background: var(--ground);
	}
	.name {
		flex: 1;
		min-width: 0;
		padding-inline-start: 4px;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		opacity: 0;
		transition: opacity 100ms linear;
	}
	.passed {
		opacity: 1;
	}
	/* Sideways there is little height. */
	@media (max-height: 480px) {
		header {
			min-height: calc(48px + var(--safe-top));
		}
	}
</style>
