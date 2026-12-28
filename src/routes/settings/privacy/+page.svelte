<script lang="ts">
	import { number, sentences, t } from '$lib/i18n/index.svelte.ts';
	import { goto } from '$app/navigation';
	import { follows } from '$lib/data/follows.svelte.ts';
	import { history } from '$lib/data/history.svelte.ts';
	import type { Settings } from '$lib/data/model.ts';
	import { searches, SEARCH_LIMIT } from '$lib/data/searches.svelte.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { HISTORY_LIMIT } from '$lib/data/tables.svelte.ts';
	import { Device, Router } from '$lib/native/index.ts';
	import { Button, Confirm, Header, Row, Sheet, Switch, toast } from '$lib/ui/index.ts';
	import { change, changeAppLock, changeCache, changeWindow, keepOf, keepOptions, keepPatch, type Keep } from '../change.ts';
	import Choice from '../Choice.svelte';
	import { questions } from '../question.svelte.ts';
	import { watchRoute } from '../route.svelte.ts';
	import { howItWorks } from './explain.ts';

	const route = watchRoute();
	const s = $derived(settings.current);
	const note = $derived(route.state ? howItWorks(route.state, { asYouType: s.onlineSuggestions, follows: follows.list.length }) : []);

	/** Before Android 13 the only way to hide the preview also blocks screenshots. */
	let sdk = $state<number | null>(null);
	$effect(() => {
		Device.info().then((i) => (sdk = i.sdk), () => {});
	});
	const oneFlag = $derived(sdk !== null && sdk < 33);

	const question = questions();

	function kept(keep: Keep): string {
		if (keep === 'session') return t('privacy.historySession');
		if (keep === '0') return t('privacy.historyLimit', { count: HISTORY_LIMIT });
		return t('privacy.historyDays', { count: Number(keep), limit: HISTORY_LIMIT });
	}

	function keepHistory(on: boolean) {
		if (on) return void change(keepPatch(s.historyDays === 0 ? '0' : (String(s.historyDays) as Keep)));
		const off = () => change({ history: 'off' });
		const n = history.entries.length;
		if (n === 0) return void off();
		question.ask({
			title: t('privacy.stopHistory'),
			text: t('privacy.stopHistoryText', { count: n }),
			action: t('privacy.stopHistoryAction'),
			run: off
		});
	}
	function keepFor(keep: Keep) {
		const run = () => change(keepPatch(keep));
		const n = history.entries.length;
		if (keep === 'session' && n > 0) {
			return question.ask({
				title: t('privacy.keepSession'),
				text: t('privacy.keepSessionText', { count: n }),
				action: t('privacy.keepSessionAction'),
				run
			});
		}
		const days = Number(keep);
		const old = keep === 'session' || days === 0 ? 0 : history.entries.filter((e) => e.at < Date.now() - days * 86_400_000).length;
		if (old === 0) return void run();
		question.ask({
			title: t('privacy.keepDays', { count: days }),
			text: t('privacy.keepDaysText', { count: old }),
			action: t('privacy.keepDaysAction'),
			run
		});
	}
	function keepSearches(on: boolean) {
		const n = searches.list.length;
		if (on || n === 0) return void change({ recentSearches: on });
		question.ask({
			title: t('privacy.stopSearches'),
			text: t('privacy.stopSearchesText', { count: n }),
			action: t('privacy.stopSearchesAction'),
			run: () => change({ recentSearches: false })
		});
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
		bytes === 0 ? t('privacy.loadedNone')
		: bytes < MB ? t('privacy.loadedLittle')
		: number(Math.round(bytes / MB), { style: 'unit', unit: 'megabyte' })
	);
	async function clearLoaded() {
		try {
			await Router.clearCache();
			toast(t('privacy.cleared'));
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
	<div class="note">
		<b>{t('privacy.local')}</b>
		<p>{t('privacy.localText')}</p>
	</div>
	<div class="note" aria-live="polite">
		<b>{t('privacy.source')}</b>
		{#if route.failed}
			<p>{t('privacy.sourceFailed')}</p>
		{:else}
			<p>{sentences(...note)}</p>
		{/if}
	</div>

	{#if route.state?.caps.browse}
		<h2>{t('privacy.searching')}</h2>
		<Switch
			label={t('privacy.suggestions')}
			sub={t('privacy.suggestionsText')}
			checked={s.onlineSuggestions}
			onchange={(onlineSuggestions) => change({ onlineSuggestions })}
		/>
	{/if}

	<h2>{t('privacy.onPhone')}</h2>
	<Switch
		label={t('privacy.history')}
		sub={s.history === 'off' ? t('privacy.historyOff') : kept(keepOf(s))}
		checked={s.history !== 'off'}
		onchange={keepHistory}
	/>
	{#if s.history !== 'off'}
		<Choice label={t('privacy.howLong')} quietLabel options={keepOptions()} value={keepOf(s)} onchange={keepFor} />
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
	<Row title={t('privacy.clearLoaded')} sub={size} onclick={bytes > 0 ? clearLoaded : undefined} />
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

	<Switch
		label={t('privacy.askWebsite')}
		checked={s.askBeforeOpening}
		onchange={(askBeforeOpening) => change({ askBeforeOpening })}
	/>

	<p class="know">{t('privacy.know')}</p>

	<div class="after"><Button wide onclick={() => (erase = true)}>{t('erase.everything')}</Button></div>
</main>

<Confirm
	open={question.open}
	title={question.last?.title ?? ''}
	text={question.last?.text ?? ''}
	action={question.last?.action ?? ''}
	danger
	onconfirm={() => question.last?.run()}
	onclose={question.close}
/>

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
	.quiet {
		color: var(--ink-2);
	}
	.know {
		margin-top: 16px;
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
