<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import type { Snippet } from 'svelte';
	import { overlay } from './overlay.svelte.ts';

	/** Pull down at the top of the page to refresh. The same action must also be in the menu. */
	let { onrefresh, children }: { onrefresh: () => unknown; children: Snippet } = $props();

	const FAR = 88;
	let node: HTMLElement;
	let pull = $state(0);

	$effect(() => {
		let startX = 0;
		let startY = 0;
		let active = false;
		const atTop = () => {
			for (let el: Element | null = node; el; el = el.parentElement) if (el.scrollTop > 0) return false;
			return true;
		};
		const start = (e: TouchEvent) => {
			active = e.touches.length === 1 && overlay.depth === 0 && atTop();
			[startX, startY] = [e.touches[0].clientX, e.touches[0].clientY];
		};
		const move = (e: TouchEvent) => {
			if (!active) return;
			const dx = Math.abs(e.touches[0].clientX - startX);
			const dy = e.touches[0].clientY - startY;
			if (e.touches.length > 1 || (pull === 0 && dx > Math.abs(dy)) || (dy > 0 && !atTop())) {
				active = false;
				pull = 0;
				return;
			}
			pull = Math.min(1, Math.max(0, (dy - 12) / FAR));
		};
		const end = () => {
			const go = active && pull === 1;
			active = false;
			pull = 0;
			if (go) void onrefresh();
		};
		const stop = () => {
			active = false;
			pull = 0;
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
		<div class="pull" aria-hidden="true">
			<span style:transform="scaleX({pull})"></span>
			{#if pull === 1}<p class="type-tiny">{t('home.letGo')}</p>{/if}
		</div>
	{/if}
	{@render children()}
</div>

<style>
	.pull {
		position: fixed;
		inset: var(--safe-top) 0 auto;
		z-index: calc(var(--layer-bar) + 1);
		pointer-events: none;
	}
	span {
		display: block;
		height: 3px;
		background: var(--accent);
	}
	p {
		width: max-content;
		margin: 8px auto;
		padding: 6px 10px;
		border-radius: 6px;
		background: var(--ink);
		color: var(--ground);
	}
</style>
