<script lang="ts">
	import '../app.css';
	import { onMount, type Snippet } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { BottomBar } from '$lib/ui/index.ts';
	import { showAppearance } from '$lib/app/appearance.ts';
	import Crash from '$lib/app/Crash.svelte';
	import IncomingSheet from '$lib/app/IncomingSheet.svelte';
	import { listen } from '$lib/app/incoming.svelte.ts';
	import { app, boot, goToPlace, hasBar, mayShow, place } from '$lib/app/index.ts';
	import MoveTrouble from '$lib/app/MoveTrouble.svelte';
	import { followMoves } from '$lib/app/moves.svelte.ts';
	import { passSettings } from '$lib/app/native-settings.ts';
	import Notices from '$lib/app/Notices.svelte';
	import Starting from '$lib/app/Starting.svelte';
	import StorageTrouble from '$lib/app/StorageTrouble.svelte';

	let { children }: { children: Snippet } = $props();

	/** Read out by the screen reader after each move. A screen can set a better one. */
	const TITLES: Record<string, string> = {
		'/': 'Home',
		'/search': 'Search',
		'/search/results': 'Results',
		'/pin/[id]': 'Pin',
		'/board/[username]/[slug]': 'Board',
		'/person/[username]': 'Profile',
		'/library': 'Library',
		'/library/[id]': 'Collection',
		'/library/recent': 'Recently viewed',
		'/library/search': 'Search the library',
		'/import': 'Import',
		'/settings': 'Settings',
		'/settings/privacy': 'Privacy',
		'/settings/instance': 'Binternet instance',
		'/settings/hidden': 'Hidden',
		'/settings/following': 'Following',
		'/settings/about': 'About',
		'/settings/about/licenses': 'Licenses',
		'/settings/donate': 'Donate',
		'/welcome': 'Welcome'
	};

	const path = $derived(page.url.pathname);
	const ready = $derived(app.phase === 'ready');
	const allowed = $derived(mayShow(path));

	let routerRuns = $state(false);
	let settled = $state(false);
	/** Counts the answers to where pictures come from. The screen behind the question then starts again. */
	let chosen = $state(0);

	followMoves(mayShow);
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
	const listens = $derived(ready && path !== '/welcome' && settled);
	$effect(() => {
		if (listens) return listen();
	});
</script>

<svelte:head><title>{TITLES[page.route.id ?? ''] ?? 'Pinfold'}</title></svelte:head>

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
{/if}
