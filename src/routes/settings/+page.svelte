<script lang="ts">
	import { facts, t } from '$lib/i18n/index.svelte.ts';
	import { follows } from '$lib/data/follows.svelte.ts';
	import { Device } from '$lib/native/index.ts';
	import { hidden } from '$lib/data/hidden.svelte.ts';
	import { readDamaged } from '$lib/data/migrate.ts';
	import type { Settings } from '$lib/data/model.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { instanceState } from '$lib/instance.ts';
	import { clearScreens } from '$lib/list/index.ts';
	import { fitWords, Header, nativeText, Row, Switch, toast } from '$lib/ui/index.ts';
	import Accents from './Accents.svelte';
	import { change } from './change.ts';
	import Choice from './Choice.svelte';
	import { lastBackup, saveDamaged } from './files.ts';
	import { instances } from './instance/instances.svelte.ts';
	import { sizes, themes } from './looks.ts';
	import { watchRoute } from './route.svelte.ts';

	const route = watchRoute();
	const s = $derived(settings.current);

	/** What was loaded before was sorted out by the old choice. */
	async function show(patch: Partial<Pick<Settings, 'hideAi' | 'hideShopping'>>) {
		if (await change(patch)) clearScreens();
	}

	const hiddenCount = $derived.by(() => {
		const { people, pins } = hidden;
		if (people.length + pins.length === 0) return t('settings.nothingHidden');
		const counts = [people.length > 0 && t('count.people', { count: people.length }), pins.length > 0 && t('count.pins', { count: pins.length })];
		return facts(counts.filter((c) => c !== false));
	});

	/** Before Android 12 the app's own page opens, which has no such button. */
	let sdk = $state<number | null>(null);
	$effect(() => {
		Device.info().then((i) => (sdk = i.sdk), () => {});
	});
	const hasLinkPage = $derived(sdk === null || sdk >= 31);

	let damaged = $state.raw<{ key: string; text: string }[]>([]);
	$effect(() => {
		readDamaged().then((d) => (damaged = d), () => {});
	});
	/** One system dialog at a time. */
	let saving = false;
	async function saveOld() {
		if (saving) return;
		saving = true;
		await saveDamaged(damaged);
		saving = false;
	}
</script>

<svelte:head><title>{t('place.settings')}</title></svelte:head>

<Header title={t('place.settings')} back sticky />
<main data-screen="settings" class="set">
	<h2 {@attach fitWords(t('settings.keeping'))}>{t('settings.keeping')}</h2>
	<Row title={t('place.backup')} sub={lastBackup()} href="/import" />
	{#if damaged.length > 0}
		<Row title={t('settings.oldData')} sub={t('settings.oldDataText')} onclick={saveOld} />
	{/if}
	<Row title={t('place.privacy')} sub={t('settings.privacyText')} href="/settings/privacy" />
	<Row title={t('place.instance')} sub={instances.checking ? t('instance.checking') : route.state && instanceState(route.state)} href="/settings/instance" />

	<h2 {@attach fitWords(t('settings.see'))}>{t('settings.see')}</h2>
	<Row title={t('place.following')} sub={follows.list.length > 0 ? t('count.follows', { count: follows.list.length }) : null} href="/settings/following" />
	<Row title={t('place.hidden')} sub={hiddenCount} href="/settings/hidden" />
	{#if route.state?.config?.mode === 'instance'}
		<p class="lead">{t('settings.instanceLabels')}</p>
	{:else}
		<Switch
			label={t('settings.showAi')}
			sub={t('settings.showAiText')}
			checked={!s.hideAi}
			onchange={(on) => show({ hideAi: !on })}
		/>
		<Switch label={t('settings.showProducts')} checked={!s.hideShopping} onchange={(on) => show({ hideShopping: !on })} />
	{/if}

	<h2 {@attach fitWords(t('settings.look'))}>{t('settings.look')}</h2>
	<Choice label={t('settings.theme')} options={themes()} value={s.theme} onchange={(theme) => change({ theme })} />
	<Accents value={s.accent} onchange={(accent) => change({ accent })} />
	<Choice label={t('settings.size')} options={sizes()} value={s.tileSize} onchange={(tileSize) => change({ tileSize })} />
	<Switch label={t('settings.lessMotion')} checked={s.reduceMotion} onchange={(reduceMotion) => change({ reduceMotion })} />

	<h2 {@attach fitWords(t('settings.playing'))}>{t('settings.playing')}</h2>
	<Switch label={t('settings.lessData')} sub={t('settings.lessDataText')} checked={s.lessData} onchange={(lessData) => change({ lessData })} />
	<Switch label={t('settings.repeat')} checked={s.loopShort} onchange={(loopShort) => change({ loopShort })} />

	<h2><bdi>Pinfold</bdi></h2>
	<Row title={t('settings.openLinks')} sub={hasLinkPage ? t('settings.openLinksText') : null} onclick={() => Device.openLinkSettings().catch((e) => toast(nativeText(e)))} />
	<Row title={t('place.about')} href="/settings/about" />
	<Row title={t('place.donate')} href="/settings/donate" />
</main>
