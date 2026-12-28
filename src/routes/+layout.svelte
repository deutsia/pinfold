<script lang="ts">
	import { t, type Key } from '$lib/i18n/index.svelte.ts';
	import '../app.css';
	import { onMount, untrack, type Snippet } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { library } from '$lib/data/library.svelte.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { BottomBar } from '$lib/ui/index.ts';
	import { showAppearance } from '$lib/app/appearance.ts';
	import Crash from '$lib/app/Crash.svelte';
	import IncomingSheet from '$lib/app/IncomingSheet.svelte';
	import { listen } from '$lib/app/incoming.svelte.ts';
	import { keepAgain, keepPictures } from '$lib/app/kept-pictures.ts';
	import { app, boot, goToPlace, hasBar, mayShow, place } from '$lib/app/index.ts';
	import MoveTrouble from '$lib/app/MoveTrouble.svelte';
	import { followMoves } from '$lib/app/moves.svelte.ts';
	import { passSettings } from '$lib/app/native-settings.ts';
	import { followTransitions } from '$lib/app/transitions.ts';
	import Notices from '$lib/app/Notices.svelte';
	import Starting from '$lib/app/Starting.svelte';
	import StorageTrouble from '$lib/app/StorageTrouble.svelte';
	import TurnOff from './settings/instance/TurnOff.svelte';

	let { children }: { children: Snippet } = $props();

	/** Read out by the screen reader after each move. A screen can set a better one. */
	const TITLES: Record<string, Key & `place.${string}`> = {
		'/': 'place.home',
		'/search': 'place.search',
		'/search/results': 'place.results',
		'/pin/[id]': 'place.pin',
		'/board/[username]/[slug]': 'place.board',
		'/person/[username]': 'place.profile',
		'/library': 'place.library',
		'/library/[id]': 'place.collection',
		'/library/recent': 'place.recent',
		'/library/search': 'place.searchLibrary',
		'/import': 'place.backup',
		'/link': 'place.link',
		'/settings': 'place.settings',
		'/settings/privacy': 'place.privacy',
		'/settings/instance': 'place.instance',
		'/settings/hidden': 'place.hidden',
		'/settings/following': 'place.following',
		'/settings/about': 'place.about',
		'/settings/about/licenses': 'place.licenses',
		'/settings/donate': 'place.donate',
		'/welcome': 'place.welcome'
	};

	const name = $derived(TITLES[page.route.id ?? '']);
	const path = $derived(page.url.pathname);
	const ready = $derived(app.phase === 'ready');
	const allowed = $derived(mayShow(path));

	let routerRuns = $state(false);
	let settled = $state(false);
	/** Counts the answers to where pictures come from. The screen behind the question then starts again. */
	let chosen = $state(0);

	followMoves(mayShow);
	followTransitions();
	afterNavigate(() => {
		routerRuns = true;
	});
	onMount(() => void boot());

	$effect(() => {
		if (ready && routerRuns && !allowed) void goto('/welcome', { replaceState: true });
	});
	$effect(() => {
		if (!ready) return;
		showAppearance(settings.current);
		void passSettings();
	});
	$effect(() => {
		if (!ready) return;
		void library.pins;
		untrack(keepPictures);
	});
	// `epoch` counts the changes of where pictures come from.
	let epoch: number | undefined;
	$effect(() => {
		const now = app.route?.epoch;
		if (ready && epoch !== undefined && now !== epoch) untrack(keepAgain);
		epoch = now;
	});
	const listens = $derived(ready && path !== '/welcome' && settled);
	$effect(() => {
		if (listens) return listen();
	});
</script>

<svelte:window ononline={() => ready && keepAgain()} />
<svelte:head><title>{name ? t(name) : 'Pinfold'}</title></svelte:head>

{#if app.phase === 'move-failed'}
	<MoveTrouble />
{:else if app.phase === 'unreadable'}
	<StorageTrouble />
{:else if !ready || !allowed}
	<Starting />
{:else}
	<!-- Each screen on its own: an error in one leaves the bar and the others working. -->
	{#key `${chosen} ${path}`}
		<svelte:boundary>
			{@render children()}
			{#snippet failed(error, reset)}<Crash {error} retry={reset} />{/snippet}
		</svelte:boundary>
	{/key}
	{#if hasBar(path)}<BottomBar active={place.active} onselect={goToPlace} />{/if}
	<Notices onidle={(idle) => (settled = idle)} onchosen={() => chosen++} />
	<IncomingSheet />
	<TurnOff />
{/if}
