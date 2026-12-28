<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import type { Collection } from '$lib/data/model.ts';
	import { Row, Sheet } from '$lib/ui/index.ts';
	import { saveAsFile, shareAsFile, shareAsLink } from './jobs.ts';

	interface Props {
		/** Open while there is a collection. */
		collection: Collection | null;
		onclose: () => void;
		onrename: (c: Collection) => void;
		ondelete: (c: Collection, unsave: boolean) => unknown;
		/** The order of the pictures, where they can be seen. */
		order?: { oldest: boolean; turn: () => void };
	}
	let { collection, onclose, onrename, ondelete, order }: Props = $props();

	// Stays readable while the sheet moves away.
	let last: Collection | null = null;
	const shown = $derived(collection ? (last = collection) : last);
	const filled = $derived(!!shown && shown.pinIds.length > 0);

	function then(run: (c: Collection) => unknown) {
		return () => {
			const c = shown;
			onclose();
			if (c) void run(c);
		};
	}
</script>

<Sheet open={collection !== null} title={shown?.name ?? ''} {onclose}>
	{#if order && shown && shown.pinIds.length > 1}
		<Row title={t(order.oldest ? 'library.sortOldest' : 'library.sortNewest')} icon="sort" onclick={then(order.turn)} />
	{/if}
	{#if filled}
		<Row title={t('library.shareLink')} sub={t('library.shareLinkText')} icon="share" onclick={then(shareAsLink)} />
		<Row title={t('library.shareFile')} sub={t('library.shareFileText')} icon="share" onclick={then(shareAsFile)} />
		<Row title={t('library.saveFile')} icon="download" onclick={then(saveAsFile)} />
	{/if}
	<Row title={t('library.rename')} icon="edit" onclick={then(onrename)} />
	<Row title={t('library.delete')} sub={filled ? t('library.deleteText') : null} icon="delete" danger onclick={then((c) => ondelete(c, false))} />
	{#if filled}
		<Row title={t('library.deleteAll')} sub={t('library.deleteAllText')} icon="delete" danger onclick={then((c) => ondelete(c, true))} />
	{/if}
</Sheet>
