<script lang="ts">
	import { list, t } from '$lib/i18n/index.svelte.ts';
	import { follows } from '$lib/data/follows.svelte.ts';
	import { Device } from '$lib/native/index.ts';
	import { hidden } from '$lib/data/hidden.svelte.ts';
	import { readDamaged } from '$lib/data/migrate.ts';
	import type { Settings } from '$lib/data/model.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { instanceState } from '$lib/instance.ts';
	import { clearScreens } from '$lib/list/index.ts';
	import { Header, nativeText, Row, Switch, toast } from '$lib/ui/index.ts';
	import Accents from './Accents.svelte';
	import { change } from './change.ts';
	import Choice from './Choice.svelte';
	import { saveBackup, saveDamaged } from './files.ts';
	import { watchRoute } from './route.svelte.ts';

	const route = watchRoute();
	const s = $derived(settings.current);

	/** What was loaded before was sorted out by the old choice. */
	async function show(patch: Partial<Pick<Settings, 'hideAi' | 'hideShopping'>>) {
		if (await change(patch)) clearScreens();
	}

	const themes = $derived([
		{ value: 'system', label: t('settings.themeSystem') },
		{ value: 'light', label: t('settings.themeLight') },
		{ value: 'dark', label: t('settings.themeDark') },
		{ value: 'black', label: t('settings.themeBlack') }
	] as const);
	const sizes = $derived([
		{ value: 'small', label: t('settings.sizeSmall') },
		{ value: 'normal', label: t('settings.sizeNormal') },
		{ value: 'large', label: t('settings.sizeLarge') }
	] as const);

	// Files
	let picking = $state(false);

	/** One system dialog at a time. */
	async function pick(run: () => Promise<unknown>) {
		if (picking) return;
		picking = true;
		await run();
		picking = false;
	}

	let damaged = $state.raw<{ key: string; text: string }[]>([]);
	$effect(() => {
		readDamaged().then((d) => (damaged = d), () => {});
	});
</script>

<svelte:head><title>{t('place.settings')}</title></svelte:head>

<Header title={t('place.settings')} back sticky />
<main data-screen="settings" class="set">
	<h2>{t('settings.pictures')}</h2>
	<Row title={t('place.following')} sub={follows.list.length > 0 ? t('count.follows', { count: follows.list.length }) : null} href="/settings/following" />
	<Row
		title={t('place.hidden')}
		sub={hidden.people.length + hidden.pins.length > 0
			? list([t('count.people', { count: hidden.people.length }), t('count.pins', { count: hidden.pins.length })], { type: 'unit' })
			: null}
		href="/settings/hidden"
	/>
	<Switch
		label={t('settings.showAi')}
		sub={t('settings.showAiText')}
		checked={!s.hideAi}
		onchange={(on) => show({ hideAi: !on })}
	/>
	<Switch label={t('settings.showProducts')} checked={!s.hideShopping} onchange={(on) => show({ hideShopping: !on })} />
	{#if route.state?.config?.mode === 'instance'}
		<p class="aside type-small">{t('settings.instanceLabels')}</p>
	{/if}

	<h2>{t('settings.appearance')}</h2>
	<Choice label={t('settings.theme')} options={themes} value={s.theme} onchange={(theme) => change({ theme })} />
	<Accents value={s.accent} onchange={(accent) => change({ accent })} />
	<Choice label={t('settings.size')} options={sizes} value={s.tileSize} onchange={(tileSize) => change({ tileSize })} />
	<Switch label={t('settings.lessMotion')} checked={s.reduceMotion} onchange={(reduceMotion) => change({ reduceMotion })} />

	<h2>{t('settings.data')}</h2>
	<Switch label={t('settings.lessData')} sub={t('settings.lessDataText')} checked={s.lessData} onchange={(lessData) => change({ lessData })} />
	<Switch label={t('settings.repeat')} checked={s.loopShort} onchange={(loopShort) => change({ loopShort })} />

	<div class="group">
		<Row title={t('place.privacy')} sub={t('settings.privacyText')} href="/settings/privacy" />
		<Row title={t('place.instance')} sub={route.state && instanceState(route.state)} href="/settings/instance" />
		<Row title={t('settings.openLinks')} sub={t('settings.openLinksText')} onclick={() => Device.openLinkSettings().catch((e) => toast(nativeText(e)))} />
	</div>
	<div class="group">
		<Row title={t('settings.saveBackup')} sub={t('settings.saveBackupText')} onclick={() => pick(saveBackup)} />
		<Row title={t('place.import')} sub={t('settings.importText')} href="/import" />
		{#if damaged.length > 0}
			<Row
				title={t('settings.oldData')}
				sub={t('settings.oldDataText')}
				onclick={() => pick(() => saveDamaged(damaged))}
			/>
		{/if}
	</div>
	<div class="group">
		<Row title={t('place.about')} href="/settings/about" />
		<Row title={t('place.donate')} href="/settings/donate" />
	</div>
</main>

<style>
	.aside {
		padding-block: 10px;
		color: var(--ink-2);
	}
	.group {
		margin-top: 24px;
	}
</style>
