<script lang="ts">
	import { number, t } from '$lib/i18n/index.svelte.ts';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { library } from '$lib/data/library.svelte.ts';
	import { Button, notSaved, Sheet, State, toast } from '$lib/ui/index.ts';
	import { collectionHref, freeName } from '../library/parts/local.ts';
	import { BoardFetch } from './board-fetch.svelte.ts';

	/** Gets every picture of a board and saves them as a collection. Works while it is open. */
	let { id, name, total, onclose }: { id: string; name: string; total: number; onclose: () => void } = $props();

	let open = $state(true);
	let busy = $state(false);
	// svelte-ignore state_referenced_locally
	const fetch = new BoardFetch(id);
	const got = $derived(fetch.found.length);

	onMount(() => {
		void fetch.start();
		return () => fetch.stop();
	});

	function close() {
		open = false;
		onclose();
	}
	async function save() {
		if (busy) return;
		busy = true;
		const wanted = freeName(name);
		const { result, id } = await library.createCollection(wanted, fetch.found);
		busy = false;
		if (!result.ok) return toast(notSaved(result));
		close();
		toast(t('import.savedPins', { name: wanted, count: got }), { label: t('all.open'), run: () => goto(collectionHref(id)), offer: true });
	}
</script>

<Sheet {open} title={t('board.saveAll')} onclose={close}>
	<p role="status">
		{fetch.running ? t('board.getting', { done: number(got), count: Math.max(total, got) }) : t('board.got', { count: got })}
	</p>
	{#if fetch.error}<State error={fetch.error} compact onretry={() => fetch.start()} />{/if}
	<div class="buttons">
		{#if fetch.running}
			<Button wide onclick={() => fetch.stop()}>{t('all.stop')}</Button>
		{:else}
			{#if got > 0}<Button kind="main" wide {busy} onclick={save}>{t('import.save', { count: got })}</Button>{/if}
			{#if !fetch.finished && !fetch.error}<Button wide onclick={() => fetch.start()}>{t('import.goOn')}</Button>{/if}
			<Button wide onclick={close}>{t('all.cancel')}</Button>
		{/if}
	</div>
</Sheet>

<style>
	p {
		color: var(--ink-2);
		font-variant-numeric: tabular-nums;
	}
	.buttons {
		display: grid;
		gap: 8px;
		margin-top: 20px;
	}
</style>
