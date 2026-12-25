<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { Device } from '$lib/native/index.ts';
	import { Header, LinkSheet, openAddress, Row } from '$lib/ui/index.ts';

	const SOURCE = 'https://github.com/deutsia/pinfold';
	const BINTERNET = 'https://github.com/AhwxOrg/Binternet';

	let info = $state<{ version: string } | null>(null);
	$effect(() => {
		Device.info().then((i) => (info = i), () => {});
	});

	let link = $state<string | null>(null);
	const visit = (url: string) => (settings.current.askBeforeOpening ? void (link = url) : void openAddress(url));
</script>

<svelte:head><title>{t('place.aboutApp')}</title></svelte:head>

<Header title={t('place.about')} back sticky />
<main data-screen="settings-about" class="set">
	<p class="lead">{t('about.text')}</p>
	<p class="lead">{t('privacy.localText')}</p>
	<Row title={t('about.version')} sub={info?.version || t('about.unknown')} />
	<Row title={t('about.source')} sub="github.com/deutsia/pinfold" icon="open-out" onclick={() => visit(SOURCE)} />
	<Row title={t('about.basedOn')} sub="github.com/AhwxOrg/Binternet" icon="open-out" onclick={() => visit(BINTERNET)} />
	<Row title={t('place.licenses')} sub={t('about.license')} href="/settings/about/licenses" />
</main>

<LinkSheet url={link} onclose={() => (link = null)} />
