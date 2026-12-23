<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Pin } from '../api/types.ts';
	import { library } from '../data/library.svelte.ts';
	import { downloadPin, hidePerson, hidePin, removePin, savePin, sharePin } from './pin-actions.ts';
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
		{#if saved}
			<Row title="Choose collection" icon="library" onclick={then(chooseCollection)} />
			<Row title="Remove from Library" icon="saved" onclick={then(removePin)} />
		{:else}
			<Row title="Save" icon="save" onclick={then(savePin)} />
			<Row title="Save to a collection" icon="library" onclick={then(chooseCollection)} />
		{/if}
		<Row title={shown.video?.type === 'mp4' ? 'Download video' : 'Download'} icon="download" onclick={then(downloadPin)} />
		<Row title="Share" icon="share" onclick={then(sharePin)} />
		{@render extra?.(shown)}
		{#if canHide}
			<Row title="Hide this picture" icon="hide" onclick={then((p) => hidePin(p, inGrid))} />
			{#if shown.author}
				<Row
					title="Hide everything from {shown.author.name || shown.author.username}"
					icon="block"
					onclick={then((p) => hidePerson(p, inGrid))}
				/>
			{/if}
		{/if}
	{/if}
</Sheet>
