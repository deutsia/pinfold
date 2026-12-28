<script lang="ts">
	import { online } from 'svelte/reactivity/window';
	import { t } from '$lib/i18n/index.svelte.ts';
	import type { Collection } from '$lib/data/model.ts';
	import { Row, Sheet } from '$lib/ui/index.ts';
	import { watchRoute } from '../../settings/route.svelte.ts';
	import { shareAsFile, shareAsLink, sizeProblems, type SizeProblems } from './jobs.ts';

	interface Props {
		/** Open while there is a collection. */
		collection: Collection | null;
		onclose: () => void;
	}
	let { collection, onclose }: Props = $props();

	// Stays readable while the sheet moves away.
	let last: Collection | null = null;
	const shown = $derived(collection ? (last = collection) : last);

	const route = watchRoute();
	let size = $state.raw<SizeProblems>({ link: null, file: null });
	$effect(() => {
		const c = collection;
		if (!c) return;
		size = { link: null, file: null };
		sizeProblems(c).then((found) => {
			if (c === collection) size = found;
		});
	});
	const noLink = $derived(
		route.state?.config?.mode === 'instance' ? t('library.linkInstance')
		: size.link ? size.link
		: online.current === false ? t('library.linkOffline')
		: null
	);

	function send(how: (c: Collection) => unknown) {
		const c = shown;
		onclose();
		if (c) void how(c);
	}
</script>

<Sheet open={collection !== null} title={t('library.shareTitle', { name: shown?.name ?? '' })} {onclose}>
	<p>{t('library.shareNeeds')}</p>
	<Row title={t('library.sendLink')} sub={noLink ?? t('library.sendLinkText')} icon="link" disabled={noLink !== null} onclick={() => send(shareAsLink)} />
	<Row title={t('library.sendFile')} sub={size.file ?? t('library.sendFileText')} icon="file" disabled={size.file !== null} onclick={() => send(shareAsFile)} />
	{#if noLink === null}<p class="type-small">{t('library.shareNote')}</p>{/if}
</Sheet>

<style>
	p {
		padding-block: 4px 8px;
		color: var(--ink-2);
	}
</style>
