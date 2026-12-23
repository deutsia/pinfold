<script lang="ts">
	import { goto } from '$app/navigation';
	import { clearsOnStart } from '$lib/app/native-settings.ts';
	import { follows } from '$lib/data/follows.svelte.ts';
	import { history } from '$lib/data/history.svelte.ts';
	import type { Settings } from '$lib/data/model.ts';
	import { searches, SEARCH_LIMIT } from '$lib/data/searches.svelte.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { HISTORY_LIMIT } from '$lib/data/tables.svelte.ts';
	import { Device } from '$lib/native/index.ts';
	import { Button, Confirm, Header, Sheet, Switch, toast } from '$lib/ui/index.ts';
	import { change, changeAppLock, changeCache, changeWindow, count, KEEP, keepOf, keepPatch, type Keep } from '../change.ts';
	import Choice from '../Choice.svelte';
	import { questions } from '../question.svelte.ts';
	import { watchRoute } from '../route.svelte.ts';
	import { whatLeaves } from './explain.ts';

	const route = watchRoute();
	const s = $derived(settings.current);
	const note = $derived(route.state ? whatLeaves(route.state, { asYouType: s.onlineSuggestions, follows: follows.list.length }) : []);

	/** Before Android 13 the only way to hide the preview also blocks screenshots. */
	let sdk = $state<number | null>(null);
	$effect(() => {
		Device.info().then((i) => (sdk = i.sdk), () => {});
	});
	const oneFlag = $derived(sdk !== null && sdk < 33);

	const question = questions();

	const KEPT: Record<Keep, string> = {
		session: 'Forgotten when Pinfold closes',
		'7': `For 7 days, up to ${HISTORY_LIMIT.toLocaleString('en')} pictures, only here`,
		'30': `For 30 days, up to ${HISTORY_LIMIT.toLocaleString('en')} pictures, only here`,
		'0': `The last ${HISTORY_LIMIT.toLocaleString('en')} pictures, only here`
	};

	function keepHistory(on: boolean) {
		if (on) return void changeCache(keepPatch(s.historyDays === 0 ? '0' : (String(s.historyDays) as Keep)));
		const off = () => changeCache({ history: 'off' });
		const n = history.entries.length;
		if (n === 0) return void off();
		question.ask({
			title: 'Stop keeping history?',
			text: `The ${count(n, 'picture')} in Recently viewed ${n === 1 ? 'is' : 'are'} taken off the list. What you saved stays.`,
			action: 'Stop and delete history',
			run: off
		});
	}
	function keepFor(keep: Keep) {
		const run = () => changeCache(keepPatch(keep));
		const days = Number(keep);
		const old = keep === 'session' || days === 0 ? 0 : history.entries.filter((e) => e.at < Date.now() - days * 86_400_000).length;
		if (old === 0) return void run();
		question.ask({
			title: `Keep only ${keep} days?`,
			text: `${count(old, 'older picture')} in Recently viewed ${old === 1 ? 'is' : 'are'} taken off the list.`,
			action: 'Delete older history',
			run
		});
	}
	function keepSearches(on: boolean) {
		const n = searches.list.length;
		if (on || n === 0) return void change({ recentSearches: on });
		question.ask({
			title: 'Stop keeping searches?',
			text: `The ${count(n, 'recent search', 'recent searches')} on this phone ${n === 1 ? 'is' : 'are'} deleted.`,
			action: 'Stop and delete searches',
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

	const KNOW = [
		'Pinfold has no account, sends no cookies and collects no statistics. Pinterest may still notice that the same follows or a rare search come back.',
		'What you save stays on this phone. Pinfold does not encrypt it, and Android’s own backup leaves it out. You can save a backup file in Settings.',
		'Apps you share something with can see it, and downloads are in your gallery.'
	];

	let erase = $state(false);
	let erasing = $state(false);
	const GOES = [
		'Everything in your library and all collections',
		'Follows, and what you have hidden',
		'History, searches and loaded pictures',
		'All settings, also the instance'
	];
	async function eraseAll() {
		erasing = true;
		try {
			// On a phone this ends the app, so nothing after it runs.
			await Device.eraseAll();
			erase = false;
			await goto('/', { replaceState: true });
			location.reload();
		} catch {
			toast('Not erased. You can do it in the settings of Android: Apps, Pinfold, Storage.');
		}
		erasing = false;
	}
</script>

<svelte:head><title>Privacy</title></svelte:head>

<Header title="Privacy" back sticky />
<main data-screen="settings-privacy" class="set">
	<div class="note" aria-live="polite">
		<b>What leaves this phone</b>
		{#if route.failed}
			<p>This could not be read just now.</p>
		{:else}
			<p>{note.join(' ')}</p>
		{/if}
	</div>

	{#if route.state?.caps.browse}
		<h2>While searching</h2>
		<Switch
			label="Suggestions while typing"
			sub={s.onlineSuggestions ? 'Pinterest gets the words while you type them' : 'Off. Words are sent only when you search'}
			checked={s.onlineSuggestions}
			onchange={(onlineSuggestions) => change({ onlineSuggestions })}
		/>
	{/if}

	<h2>On this phone</h2>
	<Switch
		label="Keep viewing history"
		sub={s.history === 'off' ? 'Off. Nothing is recorded' : KEPT[keepOf(s)]}
		checked={s.history !== 'off'}
		onchange={keepHistory}
	/>
	{#if s.history !== 'off'}
		<Choice label="How long to keep history" quietLabel options={KEEP} value={keepOf(s)} onchange={keepFor} />
	{/if}
	<Switch
		label="Keep recent searches"
		sub={s.recentSearches ? `The last ${SEARCH_LIMIT}, only here` : 'Off. Nothing is recorded'}
		checked={s.recentSearches}
		onchange={keepSearches}
	/>
	{#if s.cacheMb > 0}
		<Switch
			label="Delete loaded pictures"
			sub={clearsOnStart(s) ? 'Each time Pinfold starts' : 'Off. They show what you looked at'}
			checked={clearsOnStart(s)}
			onchange={(clearCacheOnStart) => changeCache({ clearCacheOnStart })}
		/>
	{/if}
	<Switch
		label="App lock"
		sub="Ask for the screen lock when opening. It does not encrypt anything"
		checked={s.appLock}
		onchange={lock}
	/>
	{#if oneFlag}
		<Switch
			label="Hide in recent apps"
			sub="Also blocks screenshots"
			checked={s.hideInRecents || s.blockScreenshots}
			onchange={(on) => setWindow({ hideInRecents: on, blockScreenshots: false })}
		/>
	{:else}
		<Switch
			label="Hide in recent apps"
			sub={s.appLock ? 'Always, while app lock is on' : s.blockScreenshots ? 'Always, while screenshots are blocked' : 'No preview of what was open'}
			checked={s.hideInRecents || s.appLock || s.blockScreenshots}
			disabled={s.appLock || s.blockScreenshots}
			onchange={(hideInRecents) => setWindow({ hideInRecents })}
		/>
		<Switch
			label="Block screenshots"
			sub="Also screen recordings"
			checked={s.blockScreenshots}
			onchange={(blockScreenshots) => setWindow({ blockScreenshots })}
		/>
	{/if}

	<h2>Leaving the app</h2>
	<Switch
		label="Ask before opening a website"
		sub="Websites open in your browser, outside Pinfold"
		checked={s.askBeforeOpening}
		onchange={(askBeforeOpening) => change({ askBeforeOpening })}
	/>

	<h2>Good to know</h2>
	{#each KNOW as line (line)}<p class="know">{line}</p>{/each}

	<div class="after"><Button wide onclick={() => (erase = true)}>Erase everything</Button></div>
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

<Sheet open={erase} title="Erase all?" role="alertdialog" describedby="erase-text" onclose={() => (erase = false)}>
	<div id="erase-text">
		<p class="quiet">This is deleted from the phone and cannot be brought back:</p>
		<ul>
			{#each GOES as line (line)}<li>{line}</li>{/each}
		</ul>
		<p class="quiet">Pictures in your gallery and files you saved stay. Pinfold closes, and starts like new the next time.</p>
	</div>
	<div class="buttons">
		<Button kind="danger" icon="delete" wide busy={erasing} onclick={eraseAll}>Erase everything</Button>
		<Button wide onclick={() => (erase = false)}>Cancel</Button>
	</div>
</Sheet>

<style>
	.quiet {
		color: var(--ink-2);
	}
	.know {
		padding-block: 4px;
		color: var(--ink-2);
	}
	ul {
		margin-block: 4px 12px;
	}
	li {
		padding-block: 10px;
		border-bottom: 1px solid var(--line);
	}
	.buttons {
		display: grid;
		gap: 8px;
		margin-top: 20px;
	}
</style>
