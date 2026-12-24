<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import type { Pin } from '../api/types.ts';
	import { library } from '../data/library.svelte.ts';
	import { Button, chooseCollection, savePin } from '../ui/index.ts';

	let { pin }: { pin: Pin } = $props();

	const saved = $derived(library.isSaved(pin.id));
	let busy = $state(false);

	async function save() {
		busy = true;
		await savePin(pin);
		busy = false;
	}
</script>

<div class={['save', { saved }]}>
	<Button
		wide
		kind={saved ? 'plain' : 'main'}
		icon={saved ? 'saved' : 'save'}
		busy={busy && !saved}
		aria-label={saved ? t('pin.savedChoose') : undefined}
		onclick={() => (saved ? chooseCollection(pin) : save())}
	>
		{t(saved ? 'pin.saved' : 'pin.save')}
	</Button>
	<span class="flap"></span>
</div>

<style>
	.save {
		--fold: 20px;
		position: relative;
		flex: 1 1 10rem;
		min-width: 0;
	}
	.save :global(.button) {
		clip-path: polygon(0 0, 100% 0, 100% 0, 100% 100%, 0 100%);
		transition:
			clip-path 220ms var(--ease-out),
			background-color 80ms linear;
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
