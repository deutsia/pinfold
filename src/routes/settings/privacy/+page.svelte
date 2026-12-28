<script lang="ts">
	import { number, sentences, t } from '$lib/i18n/index.svelte.ts';
	import { goto } from '$app/navigation';
	import { follows } from '$lib/data/follows.svelte.ts';
	import type { Settings } from '$lib/data/model.ts';
	import { SEARCH_LIMIT } from '$lib/data/searches.svelte.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { HISTORY_LIMIT } from '$lib/data/tables.svelte.ts';
	import { instanceState } from '$lib/instance.ts';
	import { Device, Router } from '$lib/native/index.ts';
	import { Button, Header, Row, Sheet, Switch, toast } from '$lib/ui/index.ts';
	import { change, changeAppLock, changeCache, changeWindow, keepOf, keepPatch, keepSearches, keepViewed, type Keep } from '../change.ts';
	import HowLong from '../HowLong.svelte';
	import { watchRoute } from '../route.svelte.ts';
	import { howItWorks } from './explain.ts';

	const route = watchRoute();
	const s = $derived(settings.current);
	const note = $derived(route.state ? howItWorks(route.state, follows.list.length) : []);

	const instance = $derived.by(() => {
		if (!route.state) return null;
		return route.state.config?.mode === 'direct' ? t('privacy.instanceOff') : instanceState(route.state);
	});

	/** Before Android 13 the only way to hide the preview also blocks screenshots. */
	let sdk = $state<number | null>(null);
	$effect(() => {
		Device.info().then((i) => (sdk = i.sdk), () => {});
	});
	const oneFlag = $derived(sdk !== null && sdk < 33);

	let choosing = $state(false);

	function kept(keep: Keep): string {
		if (keep === 'session') return t('privacy.historySession');
		if (keep === '0') return t('privacy.historyLimit', { count: HISTORY_LIMIT });
		return t('privacy.historyDays', { count: Number(keep), limit: HISTORY_LIMIT });
	}

	// Only one change of this kind at a time: Android shows its own screen for the first two.
	let locking = $state(false);
	async function lock(on: boolean) {
		if (locking) return;
		locking = true;
		await changeAppLock(on);
		locking = false;
	}
	const setWindow = (patch: Partial<Pick<Settings, 'hideInRecents' | 'blockScreenshots'>>) => changeWindow(patch);

	const MB = 1024 * 1024;
	let bytes = $state(0);
	const measure = () => Router.cacheInfo().then((i) => (bytes = i.bytes), () => (bytes = 0));
	$effect(() => void measure());
	const size = $derived(
		bytes < MB ? t('privacy.loadedLittle') : number(Math.round(bytes / MB), { style: 'unit', unit: 'megabyte' })
	);
	async function clearLoaded() {
		const cleared = size;
		try {
			await Router.clearCache();
			toast(t('privacy.cleared', { size: cleared }));
		} catch {
			toast(t('fail.notCleared'));
		}
		await measure();
	}

	let erase = $state(false);
	let erasing = $state(false);
	const GOES = ['erase.library', 'erase.follows', 'erase.history', 'erase.settings'] as const;
	async function eraseAll() {
		erasing = true;
		try {
			// On a phone this ends the app, so nothing after it runs.
			await Device.eraseAll();
			erase = false;
			await goto('/', { replaceState: true });
			location.reload();
		} catch {
			toast(t('erase.failed'));
		}
		erasing = false;
	}
</script>

<svelte:head><title>{t('place.privacy')}</title></svelte:head>

<Header title={t('place.privacy')} back sticky />
<main data-screen="settings-privacy" class="set">
	<p class="lead">{t('privacy.text')}</p>

	<h2>{t('privacy.remembers')}</h2>
	<Switch
		label={t('place.recent')}
		sub={t(s.history === 'off' ? 'privacy.historyOff' : 'privacy.historyOn')}
		checked={s.history !== 'off'}
		onchange={(on) => keepViewed(on ? keepPatch(String(s.historyDays) as Keep) : { history: 'off' })}
	/>
	{#if s.history !== 'off'}
		<Row title={t('privacy.keepFor')} sub={kept(keepOf(s))} arrow onclick={() => (choosing = true)} />
	{/if}
	<Switch
		label={t('privacy.searches')}
		sub={s.recentSearches ? t('privacy.searchesOn', { count: SEARCH_LIMIT }) : t('privacy.searchesOff')}
		checked={s.recentSearches}
		onchange={keepSearches}
	/>
	<Switch
		label={t('privacy.keepLoaded')}
		sub={t('privacy.keepLoadedText')}
		checked={!s.clearCacheOnStart}
		onchange={(on) => changeCache(!on)}
	/>
	{#if bytes > 0}<Row title={t('privacy.clearLoaded')} sub={t('privacy.loadedSize', { size })} onclick={clearLoaded} />{/if}

	<h2>{t('privacy.others')}</h2>
	<Switch
		label={t('privacy.lock')}
		sub={t('privacy.lockText')}
		checked={s.appLock}
		onchange={lock}
	/>
	{#if oneFlag}
		<Switch
			label={t('privacy.recents')}
			sub={t('privacy.recentsBlocks')}
			checked={s.hideInRecents || s.blockScreenshots}
			onchange={(on) => setWindow({ hideInRecents: on, blockScreenshots: false })}
		/>
	{:else}
		<Switch
			label={t('privacy.recents')}
			sub={t(s.appLock ? 'privacy.recentsLocked' : s.blockScreenshots ? 'privacy.recentsBlocked' : 'privacy.recentsText')}
			checked={s.hideInRecents || s.appLock || s.blockScreenshots}
			disabled={s.appLock || s.blockScreenshots}
			onchange={(hideInRecents) => setWindow({ hideInRecents })}
		/>
		<Switch
			label={t('privacy.screenshots')}
			sub={t('privacy.screenshotsText')}
			checked={s.blockScreenshots}
			onchange={(blockScreenshots) => setWindow({ blockScreenshots })}
		/>
	{/if}

	<h2>{t('privacy.websites')}</h2>
	<p class="lead sees" aria-live="polite">{route.failed ? t('privacy.sourceFailed') : sentences(...note)}</p>
	<Row title={t('place.instance')} sub={instance} href="/settings/instance" />
	{#if route.state?.caps.browse}
		<Switch
			label={t('privacy.suggestions')}
			sub={t('privacy.suggestionsText')}
			checked={s.onlineSuggestions}
			onchange={(onlineSuggestions) => change({ onlineSuggestions })}
		/>
	{/if}
	<Switch
		label={t('privacy.askWebsite')}
		checked={s.askBeforeOpening}
		onchange={(askBeforeOpening) => change({ askBeforeOpening })}
	/>

	<div class="after"><Button wide onclick={() => (erase = true)}>{t('erase.everything')}</Button></div>
</main>

<HowLong open={choosing} onclose={() => (choosing = false)} />

<Sheet open={erase} title={t('erase.title')} role="alertdialog" describedby="erase-text" onclose={() => (erase = false)}>
	<div id="erase-text">
		<p class="quiet">{t('erase.text')}</p>
		<ul>
			{#each GOES as line (line)}<li>{t(line)}</li>{/each}
		</ul>
		<p class="quiet">{t('erase.stays')}</p>
	</div>
	<div class="buttons">
		<Button kind="danger" icon="delete" wide busy={erasing} onclick={eraseAll}>{t('erase.everything')}</Button>
		<Button wide onclick={() => (erase = false)}>{t('all.cancel')}</Button>
	</div>
</Sheet>

<style>
	.sees {
		padding-top: 0;
	}
	.quiet {
		color: var(--ink-2);
	}
	ul {
		margin-block: 4px 12px;
	}
	li {
		padding-block: 6px;
	}
	.buttons {
		display: grid;
		gap: 8px;
		margin-top: 20px;
	}
</style>
