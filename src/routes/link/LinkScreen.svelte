<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { newTry, toApiError } from '$lib/api/index.ts';
	import type { ApiError } from '$lib/api/types.ts';
	import { leaveScreen, mayAskPinterest, noteWhoIsAsked, place, screenKey, waits, whenAskedAgain } from '$lib/app/index.ts';
	import { lookUpShortLink, pastedLink } from '$lib/feed/links.ts';
	import { t } from '$lib/i18n/index.svelte.ts';
	import { askTurnOff, Header, State } from '$lib/ui/index.ts';

	/** Asks pin.it where a short link leads and goes there. When that fails the link stays, to try again. */
	let { url }: { url: string } = $props();

	const link = untrack(() => pastedLink(url));
	const short = link?.kind === 'short' ? link.url : null;
	const name = short?.replace(/^https?:\/\//, '') ?? '';

	let problem = $state<ApiError | null>(null);
	let nowhere = $state(short === null);
	const leaving = new AbortController();

	const screen = screenKey();
	/** Opened while an instance was on, which is off now. pin.it is not asked before a tap. */
	const held = $derived(waits(screen));
	$effect(() => noteWhoIsAsked(screen));

	async function open() {
		if (!short) return;
		const again = problem !== null;
		try {
			const href = await newTry(again, lookUpShortLink(short, leaving.signal));
			if (leaving.signal.aborted) return;
			// The same link once more, from the screen it had led to.
			if (href && href === place.behind) {
				// What was said here about Pinterest counts for the same thing there.
				if (place.behindKey) mayAskPinterest(place.behindKey);
				await leaveScreen();
			} else if (href) await goto(href, { replaceState: true });
			else [nowhere, problem] = [true, null];
		} catch (e) {
			if (!leaving.signal.aborted) problem = toApiError(e);
		}
	}

	/** After the instance was turned off for it. */
	function openNow() {
		problem = null;
		return open();
	}

	function withPinterest() {
		mayAskPinterest(screen);
		void openNow();
	}

	// The same link has come from another app again. It is still being looked up when nothing is said about it.
	whenAskedAgain(() => {
		if (held || (!problem && !nowhere)) return;
		nowhere = short === null;
		void openNow();
	});

	onMount(() => {
		if (!held) void open();
		return () => leaving.abort();
	});
</script>

<Header title={t('place.link')} back />
<main data-screen="link">
	{#if nowhere}
		<State empty={{ text: t(short ? 'link.leadsNowhere' : 'link.unknown') }} />
	{:else if held}
		<State empty={{ text: t('search.instanceOff'), action: t('link.withPinterest'), onaction: withPinterest }} />
	{:else if problem?.kind === 'not-on-route'}
		<State empty={{ text: t('link.notWithInstance'), action: t('instance.turnOff'), plain: true, onaction: () => askTurnOff(openNow) }} />
	{:else if problem}
		<State error={problem} about={t('link.notOpened', { link: name })} onretry={open} />
	{:else}
		<p>{t('link.lookingUp')}<br /><bdi class="type-small">{name}</bdi></p>
		<State loading="line" oncancel={() => history.back()} />
	{/if}
</main>

<style>
	p {
		padding: 16px 16px 20px;
		overflow-wrap: anywhere;
	}
	bdi {
		color: var(--ink-2);
	}
</style>
