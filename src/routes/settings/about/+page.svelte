<script lang="ts">
	import { settings } from '$lib/data/settings.svelte.ts';
	import { Device } from '$lib/native/index.ts';
	import { Header, LinkSheet, openAddress, Row } from '$lib/ui/index.ts';

	const SOURCE = 'https://github.com/deutsia/pinfold';
	const BINTERNET = 'https://github.com/AhwxOrg/Binternet';

	let info = $state<{ version: string; webView: string } | null>(null);
	$effect(() => {
		Device.info().then((i) => (info = i), () => {});
	});

	let link = $state<string | null>(null);
	const visit = (url: string) => (settings.current.askBeforeOpening ? void (link = url) : void openAddress(url));
</script>

<svelte:head><title>About Pinfold</title></svelte:head>

<Header title="About" back sticky />
<main data-screen="settings-about" class="set">
	<p class="lead">Pictures from Pinterest, without an account. Pinfold is an independent app, not affiliated with Pinterest.</p>
	<Row title="Version" sub={info?.version || 'Unknown'} />
	{#if info?.webView}<Row title="Android System WebView" sub={info.webView} />{/if}
	<Row title="Source code" sub="github.com/deutsia/pinfold" icon="open-out" onclick={() => visit(SOURCE)} />
	<Row title="Based on Binternet" sub="github.com/AhwxOrg/Binternet" icon="open-out" onclick={() => visit(BINTERNET)} />
	<Row title="Licenses" sub="Pinfold: GNU General Public License, version 3" href="/settings/about/licenses" />
</main>

<LinkSheet url={link} onclose={() => (link = null)} />
