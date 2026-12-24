<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import type { Snippet } from 'svelte';
	import type { Pin } from '../api/types.ts';
	import { library } from '../data/library.svelte.ts';
	import { downloadLabel, downloadPin, hidePerson, hidePin, removePin, savePin, sharePin } from './pin-actions.ts';
	import { pinName } from './pin-info.ts';
	import { chooseCollection } from './picker.svelte.ts';
	import Row from './Row.svelte';
	import Sheet from './Sheet.svelte';

	interface Props {
		/** Open while there is a pin. */
		pin: Pin | null;
		onclose: () => void;
		/** More rows. The sheet does not close by itself after them. */
		extra?: Snippet<[Pin]>;
		/** False where nothing is filtered: library and history. */
		canHide?: boolean;
		/** The grid leaves a note with Undo in place of a hidden picture, so no message is needed. */
		inGrid?: boolean;
	}
	let { pin, onclose, extra, canHide = true, inGrid = false }: Props = $props();

	let last: Pin | null = null;
	const shown = $derived(pin ? (last = pin) : last);
	const saved = $derived(!!shown && library.isSaved(shown.id));

	function then(run: (pin: Pin) => unknown) {
		return () => {
			const p = shown;
			onclose();
			if (p) void run(p);
		};
	}
</script>

<Sheet open={pin !== null} title={shown ? shown.title.trim() || pinName(shown) : ''} {onclose}>
	{#if shown}
		<!-- The rows stay where they are, whether the picture is saved or not. -->
		<Row title={t(saved ? 'pin.saved' : 'pin.save')} icon={saved ? 'saved' : 'save'} onclick={saved ? undefined : then((p) => savePin(p))} />
		<Row title={t('pin.addTo')} icon="library" onclick={then(chooseCollection)} />
		<Row title={downloadLabel(shown)} icon="download" onclick={then(downloadPin)} />
		<Row title={t('pin.share')} icon="share" onclick={then(sharePin)} />
		{@render extra?.(shown)}
		{#if canHide}
			<Row title={t('pin.hide')} icon="hide" onclick={then((p) => hidePin(p, inGrid))} />
			{#if shown.author}
				<Row
					title={t('pin.hidePerson', { name: shown.author.name || shown.author.username })}
					icon="block"
					onclick={then((p) => hidePerson(p, inGrid))}
				/>
			{/if}
		{/if}
		{#if saved}<Row title={t('pin.remove')} icon="delete" onclick={then(removePin)} />{/if}
	{/if}
</Sheet>
