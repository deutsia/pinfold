<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { Button, Folding, TwoLines } from '$lib/ui/index.ts';
	import { collectionHref } from '../library/parts/local.ts';
	import { collectionOf, progressOf, saveBoard } from './save-board.svelte.ts';

	/** Saves the board as a collection. After that it says how far this is, and opens the collection. */
	let { id, name, total }: { id: string; name: string; total: number } = $props();

	const collection = $derived(collectionOf(id));
	const progress = $derived(collection && progressOf(collection));
	const title = $derived(t(!progress ? 'pin.saved' : progress.running ? 'board.saving' : 'board.stopped'));
	let busy = $state(false);

	async function save() {
		busy = true;
		await saveBoard(id, name, total);
		busy = false;
	}
</script>

<Folding on={!!collection && !progress}>
	{#if collection}
		<Button wide href={collectionHref(collection.id)}>
			<TwoLines {title} sub={progress ? t('select.of', progress) : collection.name} icon="next" />
		</Button>
	{:else}
		<Button wide {busy} onclick={save}><TwoLines title={t('board.saveAll')} sub={t('board.saveAllAs')} /></Button>
	{/if}
</Folding>
