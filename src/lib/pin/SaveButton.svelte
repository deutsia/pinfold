<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import type { Pin } from '../api/types.ts';
	import { library } from '../data/library.svelte.ts';
	import { Button, chooseCollection, Icon, savedLabel, savePin } from '../ui/index.ts';

	/** Saves with one tap. After that it says where the picture is and opens the collections. */
	let { pin, small = false }: { pin: Pin; small?: boolean } = $props();

	const saved = $derived(library.isSaved(pin.id));
	const collections = $derived(library.inCollections(pin.id));
	const where = $derived(
		collections.length === 0 ? t('pin.addTo') : collections.length === 1 ? collections[0].name : t('count.collections', { count: collections.length })
	);
	let busy = $state(false);

	async function save() {
		busy = true;
		await savePin(pin, false);
		busy = false;
	}
</script>

<div class={['save', { saved, small }]}>
	<Button
		wide
		kind={saved ? 'plain' : 'main'}
		busy={busy && !saved}
		aria-label={saved ? savedLabel(pin) : undefined}
		aria-haspopup={saved ? 'dialog' : undefined}
		onclick={() => (saved ? chooseCollection(pin) : save())}
	>
		{#if saved && !small}
			<span class="two">
				<span>{t('pin.saved')}<span class="where"><bdi>{where}</bdi></span></span>
				<Icon name="down" size={18} />
			</span>
		{:else}
			{t(saved ? 'pin.saved' : 'pin.save')}
		{/if}
	</Button>
	<span class="flap"></span>
</div>

<style>
	.save {
		--fold: 20px;
		position: relative;
		flex: 1 1 9rem;
		min-width: 0;
	}
	.small {
		--fold: 14px;
		flex: none;
	}
	.two {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 4px;
		text-align: start;
	}
	.two > span {
		min-width: 0;
	}
	.where {
		display: block;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-size: 0.8125rem;
		font-weight: 550;
		line-height: calc(1.1rem * var(--tall));
	}
	.save :global(.words) {
		flex: 0 1 auto;
	}
	.saved:not(.small) :global(.words) {
		flex: 1;
	}
	.save :global(.button) {
		min-height: 52px;
		clip-path: polygon(0 0, 100% 0, 100% 0, 100% 100%, 0 100%);
		transition:
			clip-path 220ms var(--ease-out),
			background-color 80ms linear;
	}
	.saved:not(.small) :global(.button) {
		padding: 4px 22px 4px 14px;
	}
	.small :global(.button) {
		min-height: 48px;
		padding: 4px 14px;
		font-size: min(1rem, 24px);
	}
	.saved :global(.button) {
		clip-path: polygon(0 0, calc(100% - var(--fold)) 0, 100% var(--fold), 100% 100%, 0 100%);
	}
	/* The focus ring would be cut off with the corner. */
	.save :global(.button:focus-visible) {
		outline-offset: -5px;
	}
	.save:not(.saved) :global(.button:focus-visible) {
		outline-color: var(--on-accent);
	}
	.flap {
		position: absolute;
		top: 0;
		right: 0;
		width: var(--fold);
		height: var(--fold);
		border-radius: 0 0 0 4px;
		background: var(--accent);
		clip-path: polygon(0 0, 100% 100%, 0 100%);
		transform: scale(0);
		transform-origin: top right;
		transition: transform 220ms var(--ease-out);
		pointer-events: none;
	}
	.saved .flap {
		transform: none;
	}
	:global([data-motion='reduced']) .save :global(.button),
	:global([data-motion='reduced']) .flap {
		transition: none;
	}
	@media (prefers-reduced-motion: reduce) {
		.save :global(.button),
		.flap {
			transition: none;
		}
	}
</style>
