<script lang="ts">
	import { list, number, sentences, t } from '$lib/i18n/index.svelte.ts';
	import { clearsOnStart, MB } from '$lib/app/native-settings.ts';
	import { follows } from '$lib/data/follows.svelte.ts';
	import { hidden } from '$lib/data/hidden.svelte.ts';
	import { readDamaged } from '$lib/data/migrate.ts';
	import type { Settings } from '$lib/data/model.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { instanceState } from '$lib/instance.ts';
	import { clearScreens } from '$lib/list/index.ts';
	import { Router } from '$lib/native/index.ts';
	import { Button, Confirm, Header, Row, Sheet, Switch, toast } from '$lib/ui/index.ts';
	import Accents from './Accents.svelte';
	import { change, changeCache } from './change.ts';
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
	const LIMITS_MB = [100, 250, 500, 1000, 0];

	let open = $state<'reset' | 'storage' | null>(null);
	const close = () => (open = null);

	// Loaded pictures
	let bytes = $state<number | null>(null);
	let emptying = $state(false);
	const measure = () => Router.cacheInfo().then((i) => (bytes = i.bytes), () => (bytes = null));
	$effect(() => void measure());
	const size = (mb: number) =>
		mb >= 1000 && mb % 1000 === 0
			? number(mb / 1000, { style: 'unit', unit: 'gigabyte' })
			: number(mb, { style: 'unit', unit: 'megabyte' });
	const used = $derived(
		bytes === null ? null : bytes === 0 ? t('settings.usedNone') : bytes < MB ? t('settings.usedLittle') : size(Math.round(bytes / MB))
	);
	const limits = $derived(
		[...new Set([...LIMITS_MB, s.cacheMb])]
			.sort((a, b) => (a || Infinity) - (b || Infinity))
			.map((mb) => ({ value: String(mb), label: mb === 0 ? t('settings.keepNone') : size(mb) }))
	);

	const limit = $derived(limits.find((l) => l.value === String(s.cacheMb))?.label ?? '');

	async function setLimit(value: string) {
		if (await changeCache({ cacheMb: Number(value) })) await measure();
	}
	async function empty() {
		emptying = true;
		try {
			await Router.clearCache();
			toast(t('settings.loadedDeleted'));
		} catch {
			toast(t('fail.notDeleted'));
		}
		await measure();
		emptying = false;
	}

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
	<h2>{t('settings.appearance')}</h2>
	<Choice label={t('settings.theme')} options={themes} value={s.theme} onchange={(theme) => change({ theme })} />
	<Accents value={s.accent} onchange={(accent) => change({ accent })} />
	<Choice label={t('settings.size')} options={sizes} value={s.tileSize} onchange={(tileSize) => change({ tileSize })} />
	<Switch label={t('settings.lessMotion')} sub={t('settings.lessMotionText')} checked={s.reduceMotion} onchange={(reduceMotion) => change({ reduceMotion })} />
	<div class="quiet"><Button kind="quiet" onclick={() => (open = 'reset')}>{t('settings.reset')}</Button></div>

	<h2>{t('settings.see')}</h2>
	<Row title={t('place.following')} sub={follows.list.length > 0 ? t('count.follows', { count: follows.list.length }) : t('settings.nothingYet')} href="/settings/following" />
	<Row
		title={t('place.hidden')}
		sub={hidden.people.length + hidden.pins.length > 0
			? list([t('count.people', { count: hidden.people.length }), t('count.pins', { count: hidden.pins.length })], { type: 'unit' })
			: t('settings.nothingYet')}
		href="/settings/hidden"
	/>
	<Switch
		label={t('settings.showAi')}
		sub={t('settings.showAiText')}
		checked={!s.hideAi}
		onchange={(on) => show({ hideAi: !on })}
	/>
	<Switch
		label={t('settings.showProducts')}
		sub={t('settings.showProductsText')}
		checked={!s.hideShopping}
		onchange={(on) => show({ hideShopping: !on })}
	/>
	{#if route.state?.config?.mode === 'instance'}
		<p class="aside type-small">{t('settings.instanceLabels')}</p>
	{/if}

	<h2>{t('settings.data')}</h2>
	<Switch label={t('settings.repeat')} sub={t('settings.repeatText')} checked={s.loopShort} onchange={(loopShort) => change({ loopShort })} />
	<Switch label={t('settings.lessData')} sub={t('settings.lessDataText')} checked={s.lessData} onchange={(lessData) => change({ lessData })} />
	<Row
		title={t('settings.loaded')}
		sub={s.cacheMb === 0 ? t('settings.loadedNone') : used ? t('settings.loadedLimit', { used, limit }) : t('settings.loadedLimitOnly', { limit })}
		arrow
		onclick={() => (open = 'storage')}
	/>

	<h2>{t('settings.privacyBackup')}</h2>
	<Row title={t('place.privacy')} sub={t('settings.privacyText')} href="/settings/privacy" />
	<Row title={t('settings.saveBackup')} sub={t('settings.saveBackupText')} onclick={() => pick(saveBackup)} />
	<Row title={t('settings.openBackup')} sub={t('settings.openBackupText')} href="/import" />
	{#if damaged.length > 0}
		<Row
			title={t('settings.oldData')}
			sub={t('settings.oldDataText')}
			onclick={() => pick(() => saveDamaged(damaged))}
		/>
	{/if}

	<h2>{t('settings.more')}</h2>
	<Row title={t('place.instance')} sub={route.state && instanceState(route.state)} href="/settings/instance" />
	<Row title={t('place.about')} sub={t('settings.aboutText')} href="/settings/about" />
	<Row title={t('place.donate')} href="/settings/donate" />
</main>

<Confirm
	open={open === 'reset'}
	title={t('settings.resetTitle')}
	text={t('settings.resetText')}
	action={t('settings.reset')}
	onconfirm={async () => {
		const r = await settings.resetAppearance();
		toast(t(r.ok ? 'settings.resetDone' : 'fail.notChanged'));
	}}
	onclose={close}
/>

<Sheet open={open === 'storage'} title={t('settings.loaded')} onclose={close}>
	<p class="explain">
		{sentences(
			t('settings.loadedText'),
			t(s.cacheMb === 0 ? 'settings.loadedTextNone' : clearsOnStart(s) ? 'settings.loadedTextStart' : 'settings.loadedTextStay')
		)}
	</p>
	<Choice label={t('settings.limit')} options={limits} value={String(s.cacheMb)} onchange={setLimit} />
	<div class="buttons"><Button wide busy={emptying} disabled={bytes === 0} onclick={empty}>{!used || bytes === 0 ? t('settings.deleteNothing') : (bytes ?? 0) < MB ? t('settings.deleteLoadedThem') : t('settings.deleteLoaded', { size: used })}</Button></div>
</Sheet>

<style>
	.quiet {
		margin: 4px -8px 0;
	}
	.aside {
		padding-block: 10px;
		color: var(--ink-2);
	}
	.explain {
		color: var(--ink-2);
	}
	.buttons {
		margin-top: 20px;
	}
</style>
