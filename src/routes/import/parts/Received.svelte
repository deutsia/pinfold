<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import type { Pin } from '$lib/api/types.ts';
	import { BarBelow, Button, fitWords, PinActions, PinGrid } from '$lib/ui/index.ts';
	import { pinCount, savedList } from '../../library/parts/local.ts';
	import { watchRoute } from '../../settings/route.svelte.ts';
	import Blocks from './Blocks.svelte';

	interface Props {
		name: string;
		pins: Pin[];
		/** It came by a link or a code, and not from a file that may be the user's own. */
		shared: boolean;
		/** What is missing, one sentence each. */
		notes: string[];
		/** Whether the pictures may load. */
		showing: boolean;
		screenKey: string;
		busy: boolean;
		onsave: () => void;
	}
	/** A collection from somebody else. It can be looked at before it is saved. */
	let { name, pins, shared, notes, showing = $bindable(), screenKey, busy, onsave }: Props = $props();

	const route = watchRoute();
	const mode = $derived(route.state?.config?.mode);
	/** Until it is known whether an instance is on, nothing loads and nothing is asked. */
	const known = $derived(route.state !== null || route.failed);
	$effect(() => {
		// Without an instance there is nothing to decide. While pictures are blocked, the button stays.
		if (mode === 'direct' && !showing) showing = true;
	});
	const list = savedList(() => pins);
	let menuPin = $state.raw<Pin | null>(null);
	const show = () => void (showing = known);
</script>

<div class="facts type-small">
	<p>{shared ? t('import.sharedWithYou', { count: pins.length }) : pinCount(pins.length)}</p>
	{#each notes as note (note)}<p>{note}</p>{/each}
</div>
{#if showing}
	<PinGrid {list} filtered={false} {screenKey} label={name} onmenu={(pin) => (menuPin = pin)} />
{:else}
	<div class="closed">
		<Blocks {pins} onclick={show} />
		{#if known && mode !== 'direct'}
			<div class="card">
				<Button kind="main" onclick={show}>{t('import.show')}</Button>
				{#if mode === 'instance'}<p class="type-small" {@attach fitWords(t('import.fromInstance'))}>{t('import.fromInstance')}</p>{/if}
			</div>
		{/if}
	</div>
{/if}

<BarBelow label={name}>
	<div class="save"><Button kind={showing ? 'main' : 'plain'} wide {busy} onclick={onsave}>{t('import.toLibrary')}</Button></div>
</BarBelow>
<PinActions pin={menuPin} onclose={() => (menuPin = null)} canHide={false} />

<style>
	.facts {
		padding: 0 16px 12px;
		color: var(--ink-2);
	}
	.closed {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		min-height: 10rem;
	}
	.closed > :global(*) {
		grid-area: 1 / 1;
	}
	/* In the middle of the screen, and never beside the last block. */
	.card {
		position: sticky;
		top: max(4rem, calc(50vh - 9rem));
		place-self: start center;
		max-width: calc(100% - 32px);
		margin-top: min(20vh, 9rem);
		padding: 16px 20px;
		border-radius: 16px;
		background: var(--ground);
		text-align: center;
	}
	.card p {
		margin-top: 8px;
		color: var(--ink-2);
	}
	.save {
		flex: 1;
		min-width: 0;
		padding: 12px 16px;
	}
</style>
