<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import type { Page, Pin, PinId } from '../api/types.ts';
	import { isNumericId } from '../api/index.ts';
	import { cleanLink } from '../api/urls.ts';
	import { history } from '../data/history.svelte.ts';
	import { settings } from '../data/settings.svelte.ts';
	import { allowPin, loadScreen, pagedList } from '../list/index.ts';
	import {
		downloadPin, Header, Icon, IconButton, LinkSheet, openAddress, PinGrid, pinName, reducedMotion, sharePicture, sharePin,
		State
	} from '../ui/index.ts';
	import Clamped from './Clamped.svelte';
	import { knownPin, loadRelated, pinDetails } from './details.svelte.ts';
	import { screenKey } from './entry.ts';
	import { onlyPicture, picturesOf, usable } from './merge.ts';
	import PinMenu from './PinMenu.svelte';
	import SaveButton from './SaveButton.svelte';
	import Stage from './Stage.svelte';
	import Viewer from './Viewer.svelte';

	interface Props {
		id: PinId;
		/** From the tile that was tapped. */
		given?: Pin | null;
		/** Opened by going back or forward. */
		cameBack?: boolean;
	}
	let props: Props = $props();
	// One of these is made per pin. The page state can be emptied while the screen is open.
	const { id, given, cameBack = false } = untrack(() => ({ ...props }));

	const LONG_TITLE = 120;

	const details = pinDetails(id, knownPin(id, given));
	const pin = $derived(details.pin);
	const key = screenKey(cameBack);
	const returned = loadScreen<Pin>(key);

	const list = pagedList<Pin>({
		async load(cursor, signal): Promise<Page<Pin>> {
			if (!pin) return { items: [], next: null };
			// "Try again" below the picture is meant for the whole page.
			if (cursor === null && details.error) void details.start();
			return loadRelated(pin, cursor, signal);
		},
		allow: allowPin,
		initial: returned
	});

	let index = $state(0);
	let moving = $state(untrack(() => !reducedMotion() && !settings.current.lessData));
	let menu = $state(false);
	let viewing = $state(false);
	let website = $state<string | null>(null);
	let stage = $state<ReturnType<typeof Stage>>();

	const title = $derived(pin?.title.trim() ?? '');
	const text = $derived.by(() => {
		const about = pin?.description.trim() ?? '';
		return about === title ? '' : about;
	});
	const link = $derived(pin?.link ? cleanLink(pin.link) : null);
	const site = $derived(link ? new URL(link).hostname.replace(/^www\./, '') : '');
	const has = $derived(!!pin && usable(picturesOf(pin)[index] ?? pin.image));

	/** Said only when the list below does not say the same already, and never when nothing is lost by it. */
	const trouble = $derived.by(() => {
		const { error } = details;
		if (!error || error.kind === 'not-on-route' || error.kind === 'cancelled') return null;
		return (list.error ?? list.moreError)?.kind === error.kind ? null : error;
	});

	onMount(() => {
		void details.start();
		return () => {
			details.dispose();
			list.dispose();
		};
	});

	let noted = returned !== null;
	$effect(() => {
		if (!pin || noted) return;
		noted = true;
		const seen = pin;
		untrack(() => void history.add(seen));
	});

	function openSite() {
		if (!link) return;
		if (settings.current.askBeforeOpening) website = link;
		else void openAddress(link);
	}
	function share() {
		if (!pin) return;
		// A link leads to the first picture; for another one the picture itself is meant.
		void (index > 0 ? sharePicture(onlyPicture(pin, index)) : sharePin(pin));
	}
</script>

<svelte:head><title>{title || 'Picture'}</title></svelte:head>

{#if pin}
	<main data-screen="pin">
		<div class="hero">
			<div class="float back"><IconButton name="back" label="Go back" over onclick={() => window.history.back()} /></div>
			<Stage bind:this={stage} {pin} bind:index bind:moving onopen={() => (viewing = true)} />
			<div class="float more"><IconButton name="more" label="More actions" over aria-haspopup="dialog" onclick={() => (menu = true)} /></div>
		</div>

		<div class="page">
			<div class="act">
				<SaveButton {pin} />
				<div class="side">
					{#if has}
						<IconButton
							name="download"
							label={pin.video?.type === 'mp4' ? 'Download video' : 'Download picture'}
							onclick={() => void downloadPin(onlyPicture(pin, index))}
						/>
					{/if}
					<IconButton name="share" label="Share" onclick={share} />
				</div>
			</div>

			{#if title && title.length <= LONG_TITLE}
				<div class="title"><Clamped lines={3}><h1 class="type-heading">{title}</h1></Clamped></div>
			{:else}
				<h1 class="only-spoken">{pinName(pin)}</h1>
				{#if title}<div class="title"><Clamped lines={4}><p>{title}</p></Clamped></div>{/if}
			{/if}

			{#if pin.author || pin.board}
				<p class={['by', { first: !title }]}>
					{#if pin.author}
						<a href="/person/{encodeURIComponent(pin.author.username)}">{pin.author.name || pin.author.username}</a>
					{/if}
					{#if pin.author && pin.board}<span>in</span>{/if}
					{#if pin.board}
						<a href="/board/{encodeURIComponent(pin.board.username)}/{encodeURIComponent(pin.board.slug)}">{pin.board.name}</a>
					{/if}
				</p>
			{/if}

			{#if text}<div class="about"><Clamped lines={4}><p>{text}</p></Clamped></div>{/if}
			{#if link}
				<button type="button" class="site type-label" aria-haspopup="dialog" onclick={openSite}>
					<Icon name="open-out" size={20} /><span>{site}</span>
				</button>
			{/if}
			{#if pin.aiMarked}<p class="type-small quiet">Pinterest marks this as made with AI.</p>{/if}
			{#if details.gone}<p class="type-small quiet" role="status">This pin is no longer on Pinterest.</p>{/if}
		</div>
		{#if trouble}<State error={trouble} compact onretry={() => void details.start()} />{/if}

		<h2 class="type-section">More like this</h2>
		<PinGrid {list} screenKey={key} empty={{ text: 'Nothing similar found.' }} label="More like this" />
	</main>

	<PinMenu {pin} {index} open={menu} onclose={() => (menu = false)} />
	<LinkSheet url={website} onclose={() => (website = null)} />
	{#if viewing}
		<Viewer
			{pin}
			start={index}
			{moving}
			onclose={(last) => {
				viewing = false;
				if (last !== index) stage?.show(last);
			}}
		/>
	{/if}
{:else}
	<Header title="Picture" back />
	<main data-screen="pin">
		{#if details.loading}
			<State loading="line" oncancel={details.cancel} />
			<div class="blank" aria-hidden="true"></div>
		{:else if details.error}
			<State error={details.error} onretry={() => void details.start()} />
		{:else if details.gone}
			<State empty={{ text: 'This pin is no longer on Pinterest.', action: 'Search', href: '/search' }} />
		{:else if !isNumericId(id)}
			<State empty={{ text: 'This picture is not on the phone, and Pinterest gives it no address of its own.', action: 'Search', href: '/search' }} />
		{/if}
	</main>
{/if}

<style>
	main {
		padding-bottom: var(--safe-bottom);
	}
	.hero {
		position: relative;
	}
	.float {
		position: absolute;
		z-index: 3;
		top: calc(8px + var(--safe-top));
	}
	.back {
		inset-inline-start: calc(8px + var(--safe-left));
	}
	.more {
		inset-inline-end: calc(8px + var(--safe-right));
	}
	.page,
	h2 {
		max-width: 40rem;
		margin-inline: auto;
		padding-inline: calc(16px + var(--safe-left)) calc(16px + var(--safe-right));
	}
	.act {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
		padding-top: 12px;
	}
	.side {
		display: flex;
		gap: 8px;
		margin-inline-end: -8px;
	}
	/* With large text the two stand under the button, in line with the words. */
	.page {
		container-type: inline-size;
	}
	@container (max-width: 17rem) {
		.side {
			margin-inline: -12px;
		}
	}
	.title {
		margin-top: 16px;
	}
	.by {
		display: flex;
		flex-wrap: wrap;
		column-gap: 6px;
		align-items: center;
		color: var(--ink-2);
	}
	.first {
		margin-top: 4px;
	}
	.by a {
		display: inline-flex;
		align-items: center;
		min-width: 48px;
		min-height: 48px;
		color: var(--ink);
		font-weight: 600;
		text-decoration: none;
		overflow-wrap: anywhere;
	}
	.by a:active {
		text-decoration: underline;
		text-decoration-color: var(--accent);
		text-decoration-thickness: 2px;
		text-underline-offset: 4px;
	}
	.about {
		padding-block: 4px 8px;
	}
	.site {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 48px;
		max-width: 100%;
		margin-inline: -8px;
		padding-inline: 8px;
		border-radius: 10px;
		text-align: start;
		cursor: pointer;
	}
	.site span {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.site:active {
		background: var(--sunk);
	}
	.quiet {
		padding-block: 6px;
		color: var(--ink-2);
	}
	h2 {
		padding-block: 16px 12px;
	}
	.blank {
		height: 60vh;
		margin: 8px;
		border-radius: 6px;
		background: var(--sunk);
	}
</style>
