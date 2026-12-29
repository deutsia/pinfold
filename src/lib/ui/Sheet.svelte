<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import type { Snippet } from 'svelte';
	import { fitWords } from './fit-words.ts';
	import IconButton from './IconButton.svelte';
	import { openLayer } from './layer.ts';
	import { dim, rise } from './motion.ts';
	import { pullDown } from './pull-down.ts';

	interface Props {
		open: boolean;
		title: string;
		onclose: () => void;
		children: Snippet;
		/** Before the title, such as a small picture. */
		lead?: Snippet;
		/** False where a button at the bottom ends it. */
		canClose?: boolean;
		/** Stays at the bottom while the content scrolls. */
		footer?: Snippet;
		role?: 'dialog' | 'alertdialog';
		/** Id of the text that explains an alertdialog. */
		describedby?: string;
		/** The title is a question or a sentence of the app, which is not cut after three lines. */
		whole?: boolean;
	}
	let { open, title, onclose, children, lead, canClose = true, footer, role = 'dialog', describedby, whole = role === 'alertdialog' }: Props = $props();

	const uid = $props.id();
	let layer = $state<HTMLElement>();
	let content = $state<HTMLElement>();

	$effect(() => {
		if (open && layer) return openLayer(layer, () => onclose());
	});
	$effect(() => {
		// The layer stands under <body>, so it does not go by itself when the screen that opened it goes.
		const node = layer;
		return () => node?.remove();
	});
</script>

{#if open}
	<div class="layer" bind:this={layer} {role} aria-modal="true" aria-labelledby="{uid}-title" aria-describedby={describedby} tabindex="-1">
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		<div class="veil" onclick={onclose} in:dim|global={{ duration: 240 }} out:dim|global={{ duration: 180 }}></div>
		<div class="sheet" {@attach pullDown(() => content, () => onclose())} in:rise|global={{ duration: 240 }} out:rise|global={{ duration: 180, leaving: true }}>
			<div class="top">
				{@render lead?.()}
				<h2 class={['type-section', { whole }]} id="{uid}-title" {@attach fitWords(title)}><bdi>{title}</bdi></h2>
				{#if canClose}<IconButton name="close" label={t('all.close')} onclick={onclose} />{/if}
			</div>
			<div class="content" bind:this={content}>{@render children()}</div>
			{#if footer}<div class="footer">{@render footer()}</div>{/if}
		</div>
	</div>
{/if}

<style>
	.layer {
		position: fixed;
		inset: 0;
		z-index: var(--layer-sheet);
		display: flex;
		align-items: flex-end;
		justify-content: center;
		outline: none;
	}
	.veil {
		position: absolute;
		inset: 0;
		background: var(--veil);
	}
	.sheet {
		position: relative;
		display: flex;
		flex-direction: column;
		width: 100%;
		max-width: 560px;
		max-height: calc(100% - var(--safe-top) - 32px);
		padding: 0 var(--edge-right) max(var(--safe-bottom), var(--message-space, 0px)) var(--edge-left);
		border-radius: 16px 16px 0 0;
		border: 1px solid var(--sheet-edge);
		border-width: 1px 0 0;
		background: var(--raised);
		color: var(--ink);
	}
	.top {
		position: relative;
		flex: none;
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 64px;
		padding-block: 8px 0;
		padding-inline: 16px 4px;
	}
	/* The sheet can be pulled down. */
	.top::before {
		content: '';
		position: absolute;
		inset: 8px 0 auto;
		width: 32px;
		height: 4px;
		margin-inline: auto;
		border-radius: 2px;
		background: var(--line);
	}
	h2 {
		flex: 1;
		min-width: 0;
		margin-block: 8px;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		overflow: hidden;
	}
	/* A long name in it still leaves room for the buttons. */
	.whole {
		-webkit-line-clamp: 6;
		line-clamp: 6;
	}
	.content {
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: 0 16px 16px;
	}
	.footer {
		flex: none;
		padding: 12px 16px;
		border-top: 1px solid var(--line);
	}
	/* Sideways there is little height: only the title stays, all the rest scrolls. */
	@media (max-height: 480px) {
		.sheet {
			overflow-y: auto;
			overscroll-behavior: contain;
			scroll-padding-top: 64px;
		}
		.top {
			position: sticky;
			top: 0;
			z-index: 1;
			background: var(--raised);
		}
		.content {
			flex: none;
			overflow: visible;
		}
	}
</style>
