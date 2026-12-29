<script lang="ts" module>
	import type { BackupPreview } from '$lib/data/backup.ts';
	import type { LegacyShare } from '$lib/data/legacy.ts';
	import { alsoClear } from '$lib/list/index.ts';
	import type { PinFetch as Fetch } from './pin-fetch.svelte.ts';

	type Step =
		| { at: 'start' }
		/** On its way from Pinfold's server, or it failed. */
		| { at: 'shared'; key: string }
		/** Asks before paste.rs is contacted. */
		| { at: 'code'; code: string; url: string }
		/** Asks before Pinterest is contacted. */
		| { at: 'share'; share: LegacyShare }
		| { at: 'pins'; share: LegacyShare; fetch: Fetch }
		/** `shared`: it came by a link. */
		| { at: 'file'; preview: BackupPreview; shared: boolean };

	/** The collection a picture was opened from, for the way back. */
	let left: { screen: string; step: Step } | null = null;
	alsoClear(() => (left = null));
</script>

<script lang="ts">
	import { pieces, t } from '$lib/i18n/index.svelte.ts';
	import { onDestroy, onMount } from 'svelte';
	import { newTry } from '$lib/api/index.ts';
	import { ApiError } from '$lib/api/types.ts';
	import { leaveScreen, replaceIfStill, screenKey, whenAskedAgain } from '$lib/app/index.ts';
	import { applyBackup } from '$lib/data/backup.ts';
	import { parseImportField } from '$lib/data/legacy.ts';
	import { library } from '$lib/data/library.svelte.ts';
	import { pastedLink } from '$lib/feed/links.ts';
	import { openLink } from '$lib/feed/search.ts';
	import type { SaveResult } from '$lib/data/model.ts';
	import { Router } from '$lib/native/index.ts';
	import { Button, fitWords, Header, notSaved, overlay, State, toast } from '$lib/ui/index.ts';
	import { collectionHref, freeName } from '../../library/parts/local.ts';
	import { PinFetch } from './pin-fetch.svelte.ts';
	import { getOldShare, getShared, ImportProblem, pickFile, type Found } from './read.ts';
	import Blocks from './Blocks.svelte';
	import Received from './Received.svelte';
	import Restore from './Restore.svelte';
	import Start from './Start.svelte';

	let { incoming }: { incoming: string } = $props();

	type At<K extends Step['at']> = Extract<Step, { at: K }>;

	const screen = screenKey();
	const back = left?.screen === screen ? left.step : null;
	left = null;
	let step = $state.raw<Step>(back ?? { at: 'start' });
	/** The pictures of a collection may load. */
	let showing = $state(back !== null);
	let field = $state('');
	let fieldError = $state<string | null>(null);
	let problem = $state<string | null>(null);
	let failure = $state.raw<ApiError | null>(null);
	let busy = $state(false);
	let canFetch = $state(true);
	/** Trying again may help. */
	let canRetry = $state(false);
	/** Saved, so there is nothing to come back to. */
	let done = false;
	/** The user went on to another screen. */
	let gone = false;
	let running: AbortController | null = null;

	onMount(() => {
		if (incoming && !back) read(incoming);
	});
	whenAskedAgain(() => {
		const failed = step.at === 'shared' && !busy && (failure !== null || problem !== null);
		if (incoming && (step.at === 'start' || failed)) read(incoming);
	});
	onDestroy(() => {
		gone = true;
		stopAll();
		if (showing && !done) left = { screen, step };
	});
	// Back goes to the first step before it leaves, unless a link from outside opened this page.
	const deeper = $derived(step.at !== 'start' && !incoming);
	$effect(() => {
		if (deeper) return overlay.push(reset);
	});

	function stopAll() {
		running?.abort();
		if (step.at === 'pins') step.fetch.stop();
	}

	function show(next: Step) {
		problem = failure = null;
		showing = false;
		step = next;
		scrollTo(0, 0);
	}
	function reset() {
		stopAll();
		busy = false;
		show({ at: 'start' });
	}

	async function askFirst(next: Step) {
		show(next);
		const state = await Router.getRoute().catch(() => null);
		canFetch = !!state?.config && state.config.mode !== 'instance';
		if (!canFetch) failure = new ApiError(state?.config ? 'not-on-route' : 'route-blocked');
	}

	function read(text: string) {
		fieldError = null;
		const known = parseImportField(text);
		const link = known?.kind === 'pinterest' ? pastedLink(text) : null;
		if (known?.kind === 'shared') void getLink(known.key);
		else if (known?.kind === 'legacy-code') void askFirst({ at: 'code', code: known.code, url: known.url });
		else if (known?.kind === 'legacy-share') void askFirst({ at: 'share', share: known.share });
		else if (link) void openLink(link);
		else {
			field = text.slice(0, 2000);
			fieldError = t(text.trim() === '' ? 'import.nothing' : 'import.unknown');
		}
	}

	function open(found: Found, shared = false) {
		if (found.kind === 'share') void askFirst({ at: 'share', share: found.share });
		else show({ at: 'file', preview: found.preview, shared });
	}

	/** What was wrong with the file, or null. */
	async function choose(): Promise<string | null> {
		try {
			const found = await pickFile();
			if (found) open(found);
			return null;
		} catch (e) {
			return e instanceof ImportProblem ? e.message : t('import.fileFailed');
		}
	}

	async function getLink(key: string) {
		const again = failure !== null;
		show({ at: 'shared', key });
		const mine = (running = new AbortController());
		busy = true;
		try {
			const preview = await newTry(again, getShared(key, mine.signal));
			if (mine.signal.aborted) return;
			busy = false;
			open({ kind: 'file', preview }, true);
		} catch (e) {
			if (mine.signal.aborted) return;
			busy = false;
			if (e instanceof ApiError) failure = e;
			else {
				problem = e instanceof ImportProblem ? e.message : t('fail.other');
				canRetry = e instanceof ImportProblem && e.passing;
			}
		}
	}

	async function getCode(url: string) {
		const mine = (running = new AbortController());
		const again = failure !== null;
		busy = true;
		problem = failure = null;
		try {
			const share = await newTry(again, getOldShare(url, mine.signal));
			if (mine.signal.aborted) return;
			busy = false;
			getPins(share);
		} catch (e) {
			if (mine.signal.aborted) return;
			busy = false;
			if (e instanceof ApiError) failure = e;
			else problem = e instanceof ImportProblem ? e.message : t('fail.other');
		}
	}

	function getPins(share: LegacyShare) {
		const fetch = new PinFetch(share.ids);
		show({ at: 'pins', share, fetch });
		void fetch.start();
	}

	/** Leaves this page out of the history, so that going back does not import again. */
	const leave = (href: string) => replaceIfStill(screen, href);

	/** `from` is where the button was. Who has gone on from there meanwhile is told, but not taken away. */
	async function saved(result: SaveResult, name: string, id: string, from: Step) {
		const here = !gone && step === from;
		if (here) busy = false;
		if (!result.ok) return toast(notSaved(result));
		toast(t('import.saved', { name }));
		if (!here) return;
		done = true;
		await leave(collectionHref(id));
	}

	async function savePins() {
		if (busy || step.at !== 'pins') return;
		const from = step;
		const { share, fetch } = from;
		busy = true;
		fetch.stop();
		const name = freeName(share.name);
		const { result, id } = await library.createCollection(name, fetch.found);
		await saved(result, name, id, from);
	}

	async function saveFile() {
		if (busy || step.at !== 'file') return;
		const from = step;
		const { preview } = from;
		const { data } = preview;
		busy = true;
		const collection = { ...data.collections[0], name: freeName(preview.name) };
		const result = await applyBackup({ ...preview, data: { ...data, collections: [collection] } });
		await saved(result, collection.name, collection.id, from);
	}

	/** What is missing from the pictures of an old code. */
	const missing = ({ share, fetch }: { share: LegacyShare; fetch: Fetch }) => [
		...(fetch.gone > 0 ? [t('import.gone', { count: fetch.gone })] : []),
		...(fetch.unreadable > 0 ? [t('import.unreadable', { count: fetch.unreadable })] : []),
		...leftOut(share.skipped)
	];
	const leftOut = (count: number) => (count > 0 ? [t('import.leftOut', { count })] : []);
	const complete = $derived(step.at === 'pins' && step.fetch.finished && step.fetch.found.length > 0);
	const title = $derived(
		step.at === 'start' ? t('place.backup')
		: step.at === 'file' && step.preview.kind === 'collection' ? step.preview.name
		: step.at === 'pins' && complete ? step.share.name
		: t('place.import')
	);
</script>

{#snippet codeStep({ code, url }: At<'code'>)}
	<section>
		<h2 class="type-heading">{t('import.codeTitle')}</h2>
		<p>{#each pieces('import.codeText') as piece, i (i)}{#if piece.place}<b class="code" dir="ltr">{code}</b>{:else}{piece.text}{/if}{/each}</p>
		{#if canFetch}
			<p class="note">{t('import.codeNote')}</p>
		{/if}
		{#if problem}<p class="error" role="alert">{problem}</p>{/if}
	</section>
	{#if failure}
		<!-- Before anything is asked, it is said who sees what. That comes first here, too. -->
		<State error={failure} onretry={() => (canFetch ? getCode(url) : askFirst({ at: 'code', code, url }))} />
	{:else}
		<div class="buttons"><Button kind="main" wide {busy} onclick={() => getCode(url)}>{t(problem ? 'all.tryAgain' : 'import.codeGet')}</Button></div>
	{/if}
	<div class="buttons"><Button wide onclick={reset}>{t('all.cancel')}</Button></div>
{/snippet}

{#snippet sharedStep({ key }: At<'shared'>)}
	{#if failure}
		<State error={failure} onretry={() => getLink(key)} />
	{:else}
		<section>
			<h2 class="type-heading">{t('library.shared')}</h2>
			{#if problem}<p class="error" role="alert">{problem}</p>{:else}<p role="status">{t('import.sharedGet')}</p>{/if}
		</section>
	{/if}
	<div class="buttons">
		{#if problem && canRetry}<Button kind="main" wide onclick={() => getLink(key)}>{t('all.tryAgain')}</Button>{/if}
		<Button wide onclick={busy || !incoming ? reset : leaveScreen}>{t(busy ? 'all.cancel' : 'all.goBack')}</Button>
	</div>
{/snippet}

{#snippet shareStep({ share }: At<'share'>)}
	<section>
		<h2 class="type-heading"><bdi>{share.name}</bdi></h2>
		{#if share.ids.length === 0}
			<p>{t('import.noneLoadable')}</p>
		{:else}
			<p>{t('import.shareText', { count: share.ids.length })}</p>
			{#if share.skipped > 0}<p>{t('import.leftOut', { count: share.skipped })}</p>{/if}
		{/if}
	</section>
	{#if share.ids.length > 0}
		{#if failure}
			<State error={failure} onretry={() => askFirst({ at: 'share', share })} />
		{:else}
			<div class="buttons"><Button kind="main" wide onclick={() => getPins(share)}>{t('import.get', { count: share.ids.length })}</Button></div>
		{/if}
	{/if}
	<div class="buttons"><Button wide onclick={reset}>{t('all.cancel')}</Button></div>
{/snippet}

{#snippet pinsStep({ share, fetch }: At<'pins'>)}
	<section>
		<h2 class="type-heading" {@attach fitWords(share.name)}><bdi>{share.name}</bdi></h2>
		{#if fetch.finished}
			<p>{t('import.foundNone')}</p>
		{:else}
			<div>
				<p class="count" role="status">{t('import.progress', { done: fetch.done, count: fetch.total })}</p>
				<div class="track"><span style:transform="scaleX({fetch.done / fetch.total})"></span></div>
			</div>
			{#if fetch.running}
				<p>{t('import.wait')}</p>
				<Button wide onclick={() => fetch.stop()}>{t('all.stop')}</Button>
			{:else if !fetch.error}
				<p>{t('import.stopped')}</p>
				<Button wide onclick={() => fetch.start()}>{t('import.goOn')}</Button>
			{/if}
		{/if}
		{#if !fetch.running}
			{#each missing({ share, fetch }) as note (note)}<p>{note}</p>{/each}
		{/if}
	</section>
	{#if fetch.error}<State error={fetch.error} onretry={() => fetch.start()} />{/if}
	<div class="buttons">
		{#if fetch.found.length > 0 && !fetch.running}
			<Button wide {busy} onclick={savePins}>{t('import.savePart', { count: fetch.found.length })}</Button>
		{/if}
		<Button wide onclick={reset}>{t(fetch.finished ? 'all.goBack' : 'all.cancel')}</Button>
	</div>
	<Blocks pins={fetch.found} height={320} />
{/snippet}

<Header {title} back={deeper ? reset : true} />
<main data-screen="import" class={{ words: title === t('place.import') || step.at === 'start' }}>
	{#if step.at === 'start'}
		<Start bind:field bind:fieldError onfile={choose} onlink={read} />
	{:else if step.at === 'shared'}
		{@render sharedStep(step)}
	{:else if step.at === 'code'}
		{@render codeStep(step)}
	{:else if step.at === 'share'}
		{@render shareStep(step)}
	{:else if step.at === 'pins'}
		{#if complete}
			<Received name={step.share.name} pins={step.fetch.found} shared notes={missing(step)} bind:showing screenKey={screen} {busy} onsave={savePins} />
		{:else}
			{@render pinsStep(step)}
		{/if}
	{:else if step.preview.kind !== 'collection'}
		<Restore preview={step.preview} onadded={() => leave('/library')} />
	{:else if step.preview.data.pins.length > 0}
		<Received
			name={step.preview.name}
			pins={step.preview.data.pins.map((s) => s.pin)}
			shared={step.shared}
			notes={leftOut(step.preview.rejected)}
			bind:showing
			screenKey={screen}
			{busy}
			onsave={saveFile}
		/>
	{:else}
		<section>
			<p>{t('import.noPictures')}</p>
			{#each leftOut(step.preview.rejected) as note (note)}<p>{note}</p>{/each}
		</section>
	{/if}
</main>

<style>
	/* Pictures take the whole width. */
	.words {
		max-width: 36rem;
		padding-bottom: 32px;
	}
	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 16px;
		padding: 8px 16px 24px;
	}
	section p {
		color: var(--ink-2);
	}
	section h2 + p {
		margin-top: -8px;
	}
	.code {
		color: var(--ink);
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	section .note {
		padding: 14px 16px;
		border-radius: 10px;
		background: var(--sunk);
		color: var(--ink);
	}
	section .error {
		color: var(--danger);
	}
	.count {
		font-variant-numeric: tabular-nums;
	}
	.track {
		height: 2px;
		margin-top: 8px;
		border-radius: 2px;
		overflow: hidden;
		background: var(--line);
	}
	.track span {
		display: block;
		height: 100%;
		background: var(--accent);
		transform-origin: left;
	}
	:dir(rtl) > .track span {
		transform-origin: right;
	}
	.buttons {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 8px;
		padding: 0 16px 8px;
	}
</style>
