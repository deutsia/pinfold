<script lang="ts">
	import { sentences, t } from '../i18n/index.svelte.ts';
	import type { Pin } from '../api/types.ts';
	import { hidden } from '../data/hidden.svelte.ts';
	import { Device } from '../native/index.ts';
	import {
		copyPicture, hidePerson, hidePin, nativeText, pictureUrls, pinName, Row, shareLink, sharePicture, Sheet, toast
	} from '../ui/index.ts';
	import { onlyPicture, picturesOf, usable } from './merge.ts';

	/** Saving, downloading and sharing have their own buttons on the page; here is the rest. */
	let { pin, index, open, onclose }: { pin: Pin; index: number; open: boolean; onclose: () => void } = $props();

	const count = $derived(picturesOf(pin).length);
	const has = $derived(usable(picturesOf(pin)[index] ?? pin.image));
	const person = $derived(pin.author);
	const name = $derived(person?.name || person?.username || '');
	const link = $derived(shareLink(pin));
	const ownHidden = $derived(hidden.pins.some((p) => p.id === pin.id));
	const personHidden = $derived(hidden.people.some((p) => p.username === person?.username));

	const then = (run: () => unknown) => () => {
		onclose();
		void run();
	};

	async function copyLink() {
		try {
			await Device.copyText({ text: link ?? '' });
			toast(t('link.copied'));
		} catch {
			toast(t('link.copyFailed'));
		}
	}

	async function downloadAll() {
		const all = picturesOf(pin).map((_, i) => onlyPicture(pin, i));
		let done = 0;
		let why = '';
		for (const one of all) {
			toast(t('pin.downloadingOf', { number: done + 1, total: all.length }));
			try {
				await Device.saveMedia({ urls: pictureUrls(one), type: 'image' });
				done++;
			} catch (e) {
				why = nativeText(e);
				break;
			}
		}
		if (done === all.length) toast(t('pin.downloadedAll', { count: done }));
		else toast(done > 0 ? sentences(t('pin.downloadedSome', { done, total: all.length }), why) : why);
	}

	async function unhide(kind: 'pin' | 'person', key: string) {
		const r = await hidden.unhide(kind, key);
		if (!r.ok) toast(t('fail.notChanged'));
	}
</script>

<Sheet {open} title={pin.title.trim() || pinName(pin)} {onclose}>
	{#if has}
		<Row title={count > 1 ? t('pin.sharePictureNumber', { number: index + 1 }) : t('pin.sharePicture')} icon="share" onclick={then(() => sharePicture(onlyPicture(pin, index)))} />
		<Row title={count > 1 ? t('pin.copyPictureNumber', { number: index + 1 }) : t('pin.copyPicture')} icon="copy" onclick={then(() => copyPicture(onlyPicture(pin, index)))} />
	{/if}
	{#if count > 1}<Row title={t('pin.downloadAll', { count })} icon="download" onclick={then(downloadAll)} />{/if}
	{#if link}<Row title={t('link.copy')} icon="open-out" onclick={then(copyLink)} />{/if}
	{#if ownHidden}
		<Row title={t('pin.show')} icon="hide" onclick={then(() => unhide('pin', pin.id))} />
	{:else}
		<Row title={t('pin.hide')} sub={t('pin.hideText')} icon="hide" onclick={then(() => hidePin(pin))} />
	{/if}
	{#if person}
		{#if personHidden}
			<Row title={t('pin.showPerson', { name })} icon="block" onclick={then(() => unhide('person', person?.username ?? ''))} />
		{:else}
			<Row title={t('pin.hidePerson', { name })} icon="block" onclick={then(() => hidePerson(pin))} />
		{/if}
	{/if}
</Sheet>
