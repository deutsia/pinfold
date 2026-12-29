<script lang="ts">
	import { pieces, t } from '../i18n/index.svelte.ts';
	import { onMount, untrack } from 'svelte';
	import type { Page, Pin, PinId } from '../api/types.ts';
	import { canFindRelated, isFromInstance, isNumericId } from '../api/index.ts';
	import { cleanLink, pickImage } from '../api/urls.ts';
	import { app, leaveIfStill, mayAskPinterest, noteWhoIsAsked, place, screenKey, waits, whenAskedAgain } from '../app/index.ts';
	import { history } from '../data/history.svelte.ts';
	import { library } from '../data/library.svelte.ts';
	import { settings } from '../data/settings.svelte.ts';
	import { health } from '../instance-health.svelte.ts';
	import { passPerson } from '../passed.ts';
	import { boardPath, personPath } from '../paths.ts';
	import { leftOut, loadScreen, pagedList, retryFailed } from '../list/index.ts';
	import {
		Button, downloadLabel, downloadPin, Header, IconButton, LinkSheet, openAddress, PinActions, PinGrid, pinName, pinTitle, reducedMotion, sharePin,
		State, Thumb, WordButton
	} from '../ui/index.ts';
	import { transition } from '../ui/hero.svelte.ts';
	import { renewCopy } from '../ui/renewed.svelte.ts';
	import Clamped from './Clamped.svelte';
	import { knownPin, loadRelated, pinDetails } from './details.svelte.ts';
	import { onlyPicture, picturesOf, usable } from './merge.ts';
	import SaveButton from './SaveButton.svelte';
	import Stage from './Stage.svelte';
	import Viewer from './Viewer.svelte';

	interface Props {
		id: PinId;
		/** From the tile that was tapped. */
		given?: Pin | null;
	}
	let props: Props = $props();
	// One of these is made per pin. The page state can be emptied while the screen is open.
	const { id, given } = untrack(() => ({ ...props }));

	const LONG_TITLE = 120;

	const known = knownPin(id, given);
	const details = pinDetails(id, known);
	const pin = $derived(details.pin);
	const key = screenKey();
	const returned = loadScreen<Pin>(key);

	const list = pagedList<Pin>({
		async load(cursor, signal): Promise<Page<Pin>> {
			if (!pin) return { items: [], next: null };
			// "Try again" below the picture is meant for the whole page.
			if (cursor === null && details.error) void details.start();
			return loadRelated(pin, cursor, signal);
		},
		leaveOut: leftOut,
		initial: returned
	});

	/**
	 * Opened while an instance was on, which is off now. Pinterest does not hear of this picture before a tap. One that is
	 * in the library stays, with its copy if there is one on the phone. Other ids than numbers come from an instance, and without the
	 * picture there is nothing to ask for.
	 */
	const held = $derived((known !== null || isNumericId(id)) && waits(key));
	const saved = library.isSaved(id);
	$effect(() => noteWhoIsAsked(key));
	/** Without an instance, opening a picture also replaces a copy that an instance sent. */
	const mayRenew = $derived(pin !== null && !held && app.route?.config?.mode === 'direct');
	$effect(() => {
		if (!mayRenew) return;
		untrack(() => {
			if (pin) void renewCopy(pickImage(pin.image, innerWidth, devicePixelRatio || 1, 'detail', settings.current.lessData).url);
		});
	});
	const wait = { text: t('search.instanceOff'), action: t(known ? 'search.withPinterest' : 'link.withPinterest'), onaction: withPinterest };
	function withPinterest() {
		mayAskPinterest(key);
		// It may have failed while the instance was still on.
		retryFailed(list);
		void details.start();
	}

	const ask = $derived(held ? withPinterest : undefined);

	whenAskedAgain(() => {
		// The list asks for the details as well.
		if (!held && !retryFailed(list) && details.error) void details.start();
	});

	let index = $state(0);
	/** A GIF has no copy on the phone, only its first picture has. */
	let moving = $derived(!held && untrack(() => !reducedMotion() && !settings.current.lessData));
	let menu = $state(false);
	let viewing = $state(false);
	let website = $state<string | null>(null);
	/** The big picture is scrolled away, so the buttons at the top get a bar behind them. */
	let past = $state(false);
	/** So is the button for saving, and the bar has one. */
	let saveGone = $state(false);
	/** Hiding changes nothing on the library screen this was opened from. */
	const stays = $derived(place.behind.startsWith('/library'));
	let bar = $state<HTMLElement>();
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
		if (!held) void details.start();
		const stop = health.watch();
		return () => {
			stop();
			details.dispose();
			list.dispose();
		};
	});

	/** Tells whether an element has gone under the bar at the top. */
	const under = (tell: (gone: boolean) => void) => (node: HTMLElement) => {
		if (!bar || typeof IntersectionObserver === 'undefined') return;
		const edge = bar.offsetHeight;
		// Measured again, because the page can still be where the screen before this one was scrolled to.
		const seen = new IntersectionObserver(() => tell(node.getBoundingClientRect().bottom <= edge), { rootMargin: `-${edge}px 0px 0px` });
		seen.observe(node);
		return () => seen.disconnect();
	};

	let noted = returned !== null;
	$effect(() => {
		if (!pin || noted) return;
		noted = true;
		const seen = pin;
		untrack(() => void history.add(seen));
	});

	/** The picture itself moves between the page and the full screen. */
	const morph = (change: () => void) => transition(pin?.id ?? null, change);

	function openSite() {
		if (!link) return;
		if (settings.current.askBeforeOpening) website = link;
		else void openAddress(link);
	}
	function share() {
		if (!pin) return;
		void sharePin(onlyPicture(pin, index));
	}
</script>

<svelte:head><title>{title || t('pin.picture')}</title></svelte:head>

{#if held && !saved}
	<Header title={t('pin.picture')} back />
	<main data-screen="pin"><State empty={wait} /></main>
{:else if pin}
	<main data-screen="pin" data-past={past || undefined}>
		<div class={['top', { past }]} bind:this={bar}>
			<IconButton name="back" label={t('all.goBack')} over={!past} onclick={() => window.history.back()} />
			{#if past}
				<button type="button" class="who" aria-label={t('pin.scrollUp', { name: pinTitle(pin) })} onclick={() => scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' })}>
					<Thumb {pin} size={36} own={held} />
					<span class="name" dir="auto">{pinTitle(pin)}</span>
				</button>
				{#if saveGone}<SaveButton {pin} small />{/if}
			{/if}
			<IconButton name="more" label={t('all.moreActions')} over={!past} aria-haspopup="dialog" onclick={() => (menu = true)} />
		</div>
		<div class="hero" {@attach under((gone) => (past = gone))}>
			<Stage bind:this={stage} {pin} bind:index bind:moving onopen={() => morph(() => (viewing = true))} held={!viewing} {ask} />
		</div>

		<div class="page">
			<div data-keep-clear>
				<div class="act" {@attach under((gone) => (saveGone = gone))}>
					<SaveButton {pin} />
					<div class="side">
						{#if has}
							<WordButton
								icon="download"
								word={t('pin.download')}
								label={downloadLabel(onlyPicture(pin, index))}
								onclick={() => void downloadPin(onlyPicture(pin, index))}
							/>
						{/if}
						<WordButton icon="share" word={t('pin.share')} onclick={share} />
					</div>
				</div>
				{#if link}
					<div class="site"><Button wide icon="open-out" aria-haspopup="dialog" onclick={openSite}>{t('pin.openSite', { site })}</Button></div>
				{/if}

				{#if title && title.length <= LONG_TITLE}
					<div class="title" data-keep-clear><Clamped lines={3}><h1 class="type-heading" dir="auto">{title}</h1></Clamped></div>
				{:else}
					<h1 class="only-spoken" dir="auto">{pinName(pin)}</h1>
					{#if title}<div class="title" data-keep-clear><Clamped lines={4}><p dir="auto">{title}</p></Clamped></div>{/if}
				{/if}
			</div>

			{#if pin.author || pin.board}
				<p class={['by', { first: !title }]}>
					{#each pin.author && pin.board ? pieces('pin.by') : [{ place: pin.author ? 'person' : 'board' }] as piece, i (i)}
						{#if piece.place === 'person' && pin.author}
							<a href={personPath(pin.author.username)} onclick={() => pin.author && passPerson(pin.author)}><bdi>{pin.author.name || pin.author.username}</bdi></a>
						{:else if piece.place === 'board' && pin.board}
							<a href={boardPath(pin.board)}><bdi>{pin.board.name}</bdi></a>
						{:else if 'text' in piece}
							<span>{piece.text}</span>
						{/if}
					{/each}
				</p>
			{/if}

			{#if text}<div class="about"><Clamped lines={4}><p class="words" dir="auto">{text}</p></Clamped></div>{/if}
			{#if pin.aiMarked}<p class="type-small quiet">{t('pin.ai')}</p>{/if}
			{#if details.gone}<p class="type-small quiet" role="status">{t('pin.gone')}</p>{/if}
		</div>
		{#if trouble}<State error={trouble} compact onretry={() => void details.start()} />{/if}

		{#if canFindRelated(pin)}
			<h2 class="type-section">{t('pin.similar')}</h2>
			<div class="beside-camera">
				{#if held}<State empty={wait} />
				{:else}<PinGrid {list} screenKey={key} empty={{ text: t('pin.noSimilar') }} label={t('pin.similar')} />{/if}
			</div>
		{:else if isFromInstance(pin.id)}
			{#if held}<State empty={wait} />{/if}
			<h2 class="type-section">{t('pin.similar')}</h2>
			<p class="page none">{t('pin.similarInstance')}</p>
		{/if}
	</main>

	<PinActions pin={menu ? pin : null} {index} {stays} own={held} onclose={() => (menu = false)} onhidden={() => void (stays || leaveIfStill(key))} />
	<LinkSheet url={website} onclose={() => (website = null)} />
	{#if viewing}
		<Viewer
			{pin}
			start={index}
			{moving}
			{ask}
			onclose={(last) => {
				void morph(() => {
					viewing = false;
					if (last !== index) stage?.show(last);
				});
			}}
		/>
	{/if}
{:else}
	<Header title={t('pin.picture')} back />
	<main data-screen="pin">
		{#if details.loading}
			<State loading="line" oncancel={details.cancel} />
			<div class="blank" aria-hidden="true"></div>
		{:else if details.error}
			<State error={details.error} onretry={() => void details.start()} />
		{:else if details.gone}
			<State empty={{ text: t('pin.gone'), action: t('search.action'), href: '/search' }} />
		{:else if !isNumericId(id)}
			<State empty={{ text: t('pin.noLink'), action: t('search.action'), href: '/search' }} />
		{/if}
	</main>
{/if}

<style>
	main {
		padding-bottom: var(--safe-bottom);
	}
	.top {
		position: fixed;
		inset: 0 0 auto;
		z-index: var(--layer-bar);
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: calc(64px + var(--safe-top));
		padding: var(--safe-top) calc(8px + var(--safe-right)) 0 calc(8px + var(--safe-left));
		pointer-events: none;
	}
	.top > :global(*) {
		pointer-events: auto;
	}
	.past {
		padding-inline: calc(4px + var(--safe-start)) calc(4px + var(--safe-end));
		border-bottom: 1px solid var(--line);
		background: var(--ground);
		pointer-events: auto;
		container-type: inline-size;
	}
	.who {
		flex: 1;
		min-width: 48px;
		min-height: 48px;
		display: flex;
		align-items: center;
		gap: 10px;
		padding-inline: 4px 8px;
		border-radius: 10px;
		text-align: start;
		cursor: pointer;
	}
	.name {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-size: min(1.125rem, 30px);
		font-weight: 650;
	}
	/* The large words leave no room for a name. */
	@container (max-width: 15rem) {
		.name {
			display: none;
		}
	}
	.page,
	h2 {
		max-width: 40rem;
		margin-inline: auto;
		padding-inline: calc(16px + var(--safe-start)) calc(16px + var(--safe-end));
	}
	.act {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
		padding-top: 12px;
	}
	.side {
		display: flex;
		margin-inline-end: -8px;
	}
	/* With large text the two stand under the button, in line with the words. */
	.page {
		container-type: inline-size;
	}
	@container (max-width: 17rem) {
		.side {
			margin-inline: -8px;
		}
	}
	.title {
		margin-top: 16px;
	}
	.by {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		color: var(--ink-2);
	}
	/* The spaces come from the text: some languages put a comma or a quotation mark right next to a name. */
	.by span {
		white-space: pre;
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
		margin-top: 8px;
		overflow-wrap: anywhere;
	}
	.quiet {
		padding-block: 6px;
		color: var(--ink-2);
	}
	h2 {
		padding-block: 16px 12px;
	}
	.none {
		padding-bottom: 24px;
		color: var(--ink-2);
	}
	.blank {
		height: 60vh;
		margin: 8px;
		border-radius: 6px;
		background: var(--sunk);
	}
</style>
