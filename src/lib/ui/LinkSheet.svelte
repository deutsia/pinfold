<script lang="ts">
	import { cleanLink, safeLink } from '../api/urls.ts';
	import { Device } from '../native/index.ts';
	import Button from './Button.svelte';
	import { openAddress } from './pin-actions.ts';
	import Sheet from './Sheet.svelte';
	import { toast } from './toast.svelte.ts';

	/** Open while there is an address. Shows all of it, without tracking parts, before anything is opened. */
	let { url, onclose }: { url: string | null; onclose: () => void } = $props();

	let last = '';
	const address = $derived.by(() => {
		if (url === null) return last;
		const safe = safeLink(url);
		return (last = safe ? cleanLink(safe) : '');
	});
	const host = $derived(address ? new URL(address).hostname : '');
	const rest = $derived(address ? address.slice(address.indexOf(host) + host.length) : '');

	function open() {
		onclose();
		void openAddress(address);
	}
	async function copy() {
		onclose();
		try {
			await Device.copyText({ text: address });
			toast('Link copied');
		} catch {
			toast('Could not copy the link.');
		}
	}
</script>

<Sheet open={url !== null} title="Open this website?" {onclose}>
	{#if address}
		<p class="address" dir="ltr"><span>{address.slice(0, address.indexOf(host))}</span><b>{host}</b><span>{rest}</span></p>
		<p class="type-small note">
			{#if address.startsWith('http:')}
				This address is not encrypted. Others on the network can see and change the page.
			{:else}
				It opens in your browser, which does not use the connection chosen in Pinfold.
			{/if}
		</p>
		<div class="buttons">
			<Button kind="main" wide icon="open-out" onclick={open}>Open in browser</Button>
			<Button wide icon="copy" onclick={copy}>Copy link</Button>
		</div>
	{:else}
		<p>This address cannot be opened safely.</p>
	{/if}
</Sheet>

<style>
	.address {
		max-height: 9rem;
		overflow-y: auto;
		padding: 12px 14px;
		border-radius: 10px;
		background: var(--sunk);
		overflow-wrap: anywhere;
		user-select: text;
	}
	.address span {
		color: var(--ink-2);
	}
	b {
		font-weight: 650;
	}
	.note {
		margin-top: 12px;
		color: var(--ink-2);
	}
	.buttons {
		display: grid;
		gap: 8px;
		margin-top: 20px;
	}
</style>
