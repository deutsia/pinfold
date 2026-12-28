<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import type { Pin } from '../api/types.ts';
	import { library } from '../data/library.svelte.ts';
	import { Button, chooseCollection, Folding, savedLabel, savePin, TwoLines } from '../ui/index.ts';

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

<div class={{ small }}>
	<Folding on={saved} {small}>
		<Button
			wide
			kind={saved ? 'plain' : 'main'}
			busy={busy && !saved}
			aria-label={saved ? savedLabel(pin) : undefined}
			aria-haspopup={saved ? 'dialog' : undefined}
			onclick={() => (saved ? chooseCollection(pin) : save())}
		>
			{#if saved && !small}
				<TwoLines title={t('pin.saved')} sub={where} icon="down" />
			{:else}
				{t(saved ? 'pin.saved' : 'pin.save')}
			{/if}
		</Button>
	</Folding>
</div>

<style>
	div {
		flex: 1 1 9rem;
		min-width: 0;
	}
	.small {
		flex: none;
	}
	div :global(.button) {
		min-height: 52px;
	}
	.small :global(.button) {
		min-height: 48px;
		padding: 4px 14px;
		font-size: min(1rem, 24px);
	}
</style>
