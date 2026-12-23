<script lang="ts">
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
	const which = $derived(count > 1 ? `picture ${index + 1}` : 'picture');
	const has = $derived(usable(picturesOf(pin)[index] ?? pin.image));
	const person = $derived(pin.author);
	const name = $derived(person?.name || person?.username);
	const link = $derived(shareLink(pin));
	const ownHidden = $derived(hidden.pins.some((p) => p.id === pin.id));
	const personHidden = $derived(hidden.people.some((p) => p.username === person?.username));

	const then = (run: () => unknown) => () => {
		onclose();
		void run();
	};

	async function copyLink() {
		try {
			await navigator.clipboard.writeText(link ?? '');
			toast('Link copied');
		} catch {
			toast('Could not copy the link.');
		}
	}

	async function downloadAll() {
		const all = picturesOf(pin).map((_, i) => onlyPicture(pin, i));
		let done = 0;
		let why = '';
		for (const one of all) {
			toast(`Downloading ${done + 1} of ${all.length}`);
			try {
				await Device.saveMedia({ urls: pictureUrls(one), type: 'image' });
				done++;
			} catch (e) {
				why = nativeText(e);
				break;
			}
		}
		if (done === all.length) toast(`Saved ${done} pictures to Pictures, in Pinfold`);
		else toast(done > 0 ? `Saved ${done} of ${all.length}. ${why}` : why);
	}

	async function unhide(kind: 'pin' | 'person', key: string) {
		const r = await hidden.unhide(kind, key);
		if (!r.ok) toast('Not changed. The phone could not store it.');
	}
</script>

<Sheet {open} title={pin.title.trim() || pinName(pin)} {onclose}>
	{#if has}
		<Row title="Share {which}" icon="share" onclick={then(() => sharePicture(onlyPicture(pin, index)))} />
		<Row title="Copy {which}" icon="copy" onclick={then(() => copyPicture(onlyPicture(pin, index)))} />
	{/if}
	{#if count > 1}<Row title="Download all {count} pictures" icon="download" onclick={then(downloadAll)} />{/if}
	{#if link}<Row title="Copy link" icon="open-out" onclick={then(copyLink)} />{/if}
	{#if ownHidden}
		<Row title="Show this again in lists" icon="hide" onclick={then(() => unhide('pin', pin.id))} />
	{:else}
		<Row title="Hide this picture" sub="It no longer appears in lists" icon="hide" onclick={then(() => hidePin(pin))} />
	{/if}
	{#if person}
		{#if personHidden}
			<Row title="Show {name} again" icon="block" onclick={then(() => unhide('person', person?.username ?? ''))} />
		{:else}
			<Row title="Hide everything from {name}" icon="block" onclick={then(() => hidePerson(pin))} />
		{/if}
	{/if}
</Sheet>
