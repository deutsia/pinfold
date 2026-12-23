<script lang="ts">
	import { Device } from '$lib/native/index.ts';
	import { Button, Header, toast } from '$lib/ui/index.ts';

	const MONERO =
		'82v1E5A3FiiVBeKentTguv83RbaHY6etLW4XTFkuFfzb9fGAetSiY6SeAttUSHqZ3XbnTHU1PzHSmGZn3dMfiBE35UgJMhq';

	async function copy() {
		try {
			await Device.copyText({ text: MONERO });
			toast('Address copied');
		} catch {
			toast("Couldn't copy the address. Hold it to select it.");
		}
	}
</script>

<svelte:head><title>Donate</title></svelte:head>

<Header title="Donate" back sticky />
<main data-screen="settings-donate" class="set">
	<p class="lead">Pinfold is free and has no ads of its own. If you like it, you can send its maker a little something.</p>
	<h2>Monero</h2>
	<p class="address" dir="ltr">{MONERO}</p>
	<div class="button"><Button wide icon="copy" onclick={copy}>Copy address</Button></div>
</main>

<style>
	.address {
		margin-top: 4px;
		padding: 14px 16px;
		border-radius: 10px;
		background: var(--sunk);
		overflow-wrap: anywhere;
		user-select: text;
	}
	.button {
		margin-top: 12px;
	}
</style>
