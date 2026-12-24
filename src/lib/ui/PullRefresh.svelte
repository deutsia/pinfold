<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';
	import { overlay } from './overlay.svelte.ts';

	/** Pull down at the top of the page to refresh. The same action must also be in the menu. */
	let { onrefresh, children }: { onrefresh: () => unknown; children: Snippet } = $props();

	/** The page follows at half the speed of the finger. This far down it refreshes. */
	const FAR = 56;
	const MOST = 88;
	let node: HTMLElement;
	let pull = $state(0);
	let active = $state(false);
	const ready = $derived(pull >= FAR);

	$effect(() => {
		let startX = 0;
		let startY = 0;
		const atTop = () => {
			for (let el: Element | null = node; el; el = el.parentElement) if (el.scrollTop > 0) return false;
			return true;
		};
		const start = (e: TouchEvent) => {
			active = e.touches.length === 1 && overlay.depth === 0 && atTop();
			[startX, startY] = [e.touches[0].clientX, e.touches[0].clientY];
		};
		const stop = () => {
			active = false;
			pull = 0;
		};
		const move = (e: TouchEvent) => {
			if (!active) return;
			const dx = Math.abs(e.touches[0].clientX - startX);
			const dy = e.touches[0].clientY - startY;
			if (e.touches.length > 1 || (pull === 0 && dx > Math.abs(dy)) || (dy > 0 && !atTop())) return stop();
			pull = Math.min(MOST, Math.max(0, (dy - 12) / 2));
		};
		const end = () => {
			const go = active && ready;
			stop();
			if (go) void onrefresh();
		};
		const passive = { passive: true };
		node.addEventListener('touchstart', start, passive);
		node.addEventListener('touchmove', move, passive);
		node.addEventListener('touchend', end, passive);
		node.addEventListener('touchcancel', stop, passive);
		return () => {
			node.removeEventListener('touchstart', start);
			node.removeEventListener('touchmove', move);
			node.removeEventListener('touchend', end);
			node.removeEventListener('touchcancel', stop);
		};
	});
</script>

<div bind:this={node}>
	{#if pull > 0}
		<span class={['sign', { ready }]} aria-hidden="true" style:translate="0 {pull - 46}px" style:rotate="{pull * 4}deg"><Icon name="refresh" size={20} /></span>
	{/if}
	<!-- Not moved at rest: a moved element would hold fixed and sticky ones inside. -->
	<div class={{ back: !active }} style:translate={pull > 0 ? `0 ${pull}px` : undefined}>{@render children()}</div>
</div>

<style>
	.back {
		transition: translate 160ms var(--ease-out);
	}
	.sign {
		position: fixed;
		inset: var(--safe-top) 0 auto;
		z-index: calc(var(--layer-bar) + 1);
		display: grid;
		place-items: center;
		width: 36px;
		height: 36px;
		margin-inline: auto;
		border-radius: 50%;
		background: var(--sunk);
		color: var(--ink-2);
		pointer-events: none;
	}
	.ready {
		background: var(--accent);
		color: var(--on-accent);
	}
	:global([data-motion='reduced']) .back {
		transition: none;
	}
	@media (prefers-reduced-motion: reduce) {
		.back {
			transition: none;
		}
	}
</style>
