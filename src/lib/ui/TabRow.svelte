<script lang="ts">
	import { language } from '../i18n/index.svelte.ts';
	import { tick, type Snippet } from 'svelte';
	import { reducedMotion } from './theme.ts';

	interface Tab { key: string; label: string }
	interface Props {
		tabs: Tab[];
		active: string;
		onselect: (key: string) => void;
		/** Name of the row for screen readers. */
		label: string;
		/** Stays at the end of the row while the words scroll. */
		end?: Snippet;
	}
	let { tabs, active, onselect, label, end }: Props = $props();
	let row: HTMLDivElement;
	/** Words are hidden past the end of the row. It fades there. */
	let more = $state(false);
	const look = () => (more = Math.abs(row.scrollLeft) + row.clientWidth < row.scrollWidth - 2);

	$effect(() => {
		void tabs;
		look();
		const sizes = new ResizeObserver(look);
		sizes.observe(row);
		sizes.observe(row.firstElementChild!);
		return () => sizes.disconnect();
	});

	$effect(() => {
		const at = row.querySelector<HTMLElement>(`[aria-selected="true"]`);
		if (!active || !at || row.scrollWidth <= row.clientWidth) return;
		const left = at.offsetLeft - (row.clientWidth - at.offsetWidth) / 2;
		row.scrollTo?.({ left, behavior: reducedMotion() ? 'auto' : 'smooth' });
	});

	async function onkeydown(e: KeyboardEvent) {
		const step = { ArrowRight: language.rtl ? -1 : 1, ArrowLeft: language.rtl ? 1 : -1 }[e.key];
		if (!step || tabs.length === 0) return;
		e.preventDefault();
		const at = tabs.findIndex((t) => t.key === active);
		onselect(tabs[(at + step + tabs.length) % tabs.length].key);
		await tick();
		row.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
	}
</script>

<div class={['all', { end }]}>
<div class={['row', { more, rtl: language.rtl }]} bind:this={row} onscroll={look}>
	<div class="tabs" role="tablist" aria-label={label}>
		{#each tabs as tab (tab.key)}
			<button
				type="button"
				role="tab"
				class="type-body"
				aria-selected={tab.key === active}
				tabindex={tab.key === active || !tabs.some((t) => t.key === active) ? 0 : -1}
				onclick={() => onselect(tab.key)}
				{onkeydown}
			>
				<span><bdi>{tab.label}</bdi></span>
			</button>
		{/each}
	</div>
</div>
{@render end?.()}
</div>

<style>
	.all {
		display: flex;
		align-items: center;
	}
	.end {
		padding-inline-end: calc(4px + var(--safe-end));
	}
	.row {
		position: relative;
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		overflow-x: auto;
		overflow-y: hidden;
		scrollbar-width: none;
		padding-inline: calc(4px + var(--safe-start)) calc(4px + var(--safe-end));
	}
	.more {
		-webkit-mask-image: linear-gradient(to left, transparent, #000 32px);
		mask-image: linear-gradient(to left, transparent, #000 32px);
	}
	.more.rtl {
		-webkit-mask-image: linear-gradient(to right, transparent, #000 32px);
		mask-image: linear-gradient(to right, transparent, #000 32px);
	}
	.row::-webkit-scrollbar {
		display: none;
	}
	.tabs {
		display: flex;
		flex: none;
	}
	button {
		display: flex;
		align-items: center;
		min-width: 48px;
		min-height: 48px;
		padding: 4px 12px;
		color: var(--ink-2);
		font-weight: 550;
		white-space: nowrap;
		cursor: pointer;
	}
	button:focus-visible {
		outline-offset: -4px;
		border-radius: 10px;
	}
	button:active {
		color: var(--ink);
	}
	span {
		position: relative;
		padding-block: 4px;
	}
	span::after {
		content: '';
		position: absolute;
		inset: auto 0 0;
		height: 2px;
		border-radius: 2px;
		background: var(--accent);
		opacity: 0;
		transition: opacity 80ms linear;
	}
	[aria-selected='true'] {
		color: var(--ink);
	}
	[aria-selected='true'] span::after {
		opacity: 1;
	}
</style>
