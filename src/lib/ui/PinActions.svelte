<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import type { Snippet } from 'svelte';
	import type { Pin } from '../api/types.ts';
	import { cleanLink } from '../api/urls.ts';
	import { hidden } from '../data/hidden.svelte.ts';
	import { library } from '../data/library.svelte.ts';
	import { onlyPicture, picturesOf, usable } from '../pin/merge.ts';
	import {
		copyLink, copyPicture, downloadEach, downloadLabel, downloadPin, hidePerson, hidePin, pinterestLink, savedLabel, savedWhere, savePin, sharePin, unhide
	} from './pin-actions.ts';
	import { pinTitle } from './pin-info.ts';
	import { chooseCollection } from './picker.svelte.ts';
	import Row from './Row.svelte';
	import Sheet from './Sheet.svelte';
	import Thumb from './Thumb.svelte';
	import WordButton from './WordButton.svelte';

	interface Props {
		/** Open while there is a pin. */
		pin: Pin | null;
		onclose: () => void;
		/** Which picture of a pin with several is on the screen, on its own page. */
		index?: number;
		/** More rows. The sheet does not close by itself after them. */
		extra?: Snippet<[Pin]>;
		/** False where nothing is filtered: library and history. */
		canHide?: boolean;
		/** After hiding the picture stays on the screen behind this, because it belongs to the library. */
		stays?: boolean;
		/** As in Picture. */
		own?: boolean;
		/** The picture or its person was hidden here. */
		onhidden?: () => void;
	}
	/** The one menu of a picture, from a long press and from the three dots. */
	let { pin, onclose, index, extra, canHide = true, stays = false, own = false, onhidden }: Props = $props();

	let last: Pin | null = null;
	const shown = $derived(pin ? (last = pin) : last);
	const saved = $derived(!!shown && library.isSaved(shown.id));
	const filed = $derived(!!shown && library.inCollections(shown.id).length > 0);
	const count = $derived(shown && index !== undefined ? picturesOf(shown).length : 1);
	/** What downloading, sharing and copying get. */
	const one = $derived(shown && onlyPicture(shown, index ?? 0));
	const website = $derived(shown?.link ? cleanLink(shown.link) : null);
	const pinterest = $derived(shown && pinterestLink(shown));
	const person = $derived(shown?.author);
	const name = $derived(person?.name || person?.username || '');
	const pinHidden = $derived(hidden.pins.some((p) => p.id === shown?.id));
	const personHidden = $derived(hidden.people.some((p) => p.username.toLowerCase() === person?.username.toLowerCase()));

	const then = (run: () => unknown) => () => {
		onclose();
		void run();
	};
	const hide = (run: () => Promise<boolean>) => then(async () => (await run()) && onhidden?.());
</script>

<Sheet open={pin !== null} title={shown ? pinTitle(shown) : ''} {onclose}>
	{#snippet lead()}<Thumb pin={shown} size={40} {own} />{/snippet}
	{#if shown && one}
		<div class="words">
			<WordButton
				kind="filled"
				icon={saved ? 'saved' : 'save'}
				word={t(saved ? 'pin.saved' : 'pin.save')}
				label={saved ? savedLabel(shown) : undefined}
				onclick={then(() => (saved ? chooseCollection(shown) : savePin(shown)))}
			/>
			{#if usable(one.image)}
				<WordButton kind="filled" icon="download" word={t('pin.download')} label={downloadLabel(one)} onclick={then(() => downloadPin(one))} />
			{/if}
			<WordButton kind="filled" icon="share" word={t('pin.share')} onclick={then(() => sharePin(one))} />
		</div>
		<Row
			title={t(filed ? 'pin.changeOrUnsave' : saved ? 'pin.addOrUnsave' : 'pin.addTo')}
			sub={filed ? savedWhere(shown) : null}
			icon="library"
			onclick={then(() => chooseCollection(shown))}
		/>
		{#if count > 1}<Row title={t('pin.downloadAll', { count })} icon="download" onclick={then(() => downloadEach(shown))} />{/if}
		{#if usable(one.image)}
			<Row title={count > 1 ? t('pin.copyPictureNumber', { number: (index ?? 0) + 1 }) : t('pin.copyPicture')} icon="copy" onclick={then(() => copyPicture(one))} />
		{/if}
		{#if website}<Row title={t('link.copyWebsite')} sub={new URL(website).hostname.replace(/^www\./, '')} icon="link" onclick={then(() => copyLink(website))} />{/if}
		{#if pinterest}<Row title={t('link.copyPinterest')} icon="link" onclick={then(() => copyLink(pinterest))} />{/if}
		{@render extra?.(shown)}
		{#if canHide}
			{#if pinHidden}
				<Row title={t('pin.show')} icon="hide" onclick={then(() => unhide('pin', shown.id))} />
			{:else}
				<Row title={t('pin.hide')} icon="hide" onclick={hide(() => hidePin(shown, stays))} />
			{/if}
			{#if person && personHidden}
				<Row title={t('pin.showPerson', { name })} icon="block" onclick={then(() => unhide('person', person.username))} />
			{:else if person}
				<Row title={t('pin.hidePerson', { name })} icon="block" onclick={hide(() => hidePerson(person, stays))} />
			{/if}
		{/if}
	{/if}
</Sheet>

<style>
	/* A word without room goes to the next line. */
	.words {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		padding-block: 8px;
	}
</style>
