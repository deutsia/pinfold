<script lang="ts">
	import { number, pieces, t } from '$lib/i18n/index.svelte.ts';
	import { onDestroy, onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { newTry } from '$lib/api/index.ts';
	import { ApiError } from '$lib/api/types.ts';
	import { applyBackup, type BackupPreview } from '$lib/data/backup.ts';
	import { parseImportField, type LegacyShare } from '$lib/data/legacy.ts';
	import { library } from '$lib/data/library.svelte.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { pastedLink } from '$lib/feed/links.ts';
	import { openLink } from '$lib/feed/search.ts';
	import { Router } from '$lib/native/index.ts';
	import { Button, Field, Header, notSaved, overlay, State, Switch, toast } from '$lib/ui/index.ts';
	import { collectionHref, freeName, nameProblem } from '../../library/parts/local.ts';
	import { PinFetch } from './pin-fetch.svelte.ts';
	import { getOldShare, getShared, ImportProblem, pickFile, type Found } from './read.ts';
	import Swatches from './Swatches.svelte';

	let { incoming }: { incoming: string } = $props();

	type Step =
		| { at: 'start' }
		/** On its way from Pinfold's server, or it failed. */
		| { at: 'shared'; key: string }
		/** Asks before paste.rs is contacted. */
		| { at: 'code'; code: string; url: string }
		/** Asks before Pinterest is contacted. */
		| { at: 'share'; share: LegacyShare }
		| { at: 'pins'; share: LegacyShare; fetch: PinFetch }
		| { at: 'file'; preview: BackupPreview };

	type At<K extends Step['at']> = Extract<Step, { at: K }>;

	let step = $state.raw<Step>({ at: 'start' });
	let field = $state('');
	let fieldError = $state<string | null>(null);
	let fileError = $state<string | null>(null);
	let problem = $state<string | null>(null);
	let failure = $state.raw<ApiError | null>(null);
	let busy = $state(false);
	let name = $state('');
	let nameError = $state<string | null>(null);
	let useLook = $state(true);
	let canFetch = $state(true);
	let running: AbortController | null = null;

	onMount(() => {
		if (incoming) read(incoming);
	});
	onDestroy(stopAll);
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
		nameError = null;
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
		fieldError = fileError = null;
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

	function open(found: Found) {
		if (found.kind === 'share') return void askFirst({ at: 'share', share: found.share });
		name = freeName(found.preview.name);
		useLook = true;
		show({ at: 'file', preview: found.preview });
	}

	async function choose() {
		busy = true;
		fileError = fieldError = null;
		try {
			const found = await pickFile();
			if (found) open(found);
		} catch (e) {
			fileError = e instanceof ImportProblem ? e.message : t('import.fileFailed');
		}
		busy = false;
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
			open({ kind: 'file', preview });
		} catch (e) {
			if (mine.signal.aborted) return;
			busy = false;
			if (e instanceof ApiError) failure = e;
			else problem = e instanceof ImportProblem ? e.message : t('fail.other');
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
		name = freeName(share.name);
		show({ at: 'pins', share, fetch });
		void fetch.start();
	}

	/** Leaves this page out of the history, so that going back does not import again. */
	const leave = (href: string) => goto(href, { replaceState: true });

	async function savePins(fetch: PinFetch) {
		nameError = nameProblem(name);
		if (nameError || busy) return;
		busy = true;
		fetch.stop();
		const { result, id } = await library.createCollection(name.trim(), fetch.found);
		busy = false;
		if (!result.ok) return toast(notSaved(result));
		toast(t('import.savedPins', { name: name.trim(), count: fetch.found.length }));
		await leave(collectionHref(id));
	}

	async function saveFile(preview: BackupPreview) {
		if (busy) return;
		const one = preview.kind === 'collection';
		nameError = one ? nameProblem(name) : null;
		if (nameError) return;
		const { data } = preview;
		busy = true;
		const result = await applyBackup({
			...preview,
			data: {
				...data,
				collections: one ? data.collections.map((c) => ({ ...c, name: name.trim() })) : data.collections,
				settings: useLook ? data.settings : {}
			}
		});
		busy = false;
		if (!result.ok) return toast(notSaved(result));
		toast(one ? t('import.saved', { name: name.trim() }) : t('import.done'));
		await leave(one ? collectionHref(data.collections[0].id) : '/library');
	}

	function contents({ counts }: BackupPreview): { label: string; value: string }[] {
		const { pins, newPins } = counts;
		const rows: [string, number, string?][] = [
			[t('import.rowPins'), pins, newPins === pins ? undefined : t('import.rowPinsNew', { total: pins, count: newPins })],
			[t('import.rowCollections'), counts.collections],
			[t('import.rowFollows'), counts.follows],
			[t('import.rowHiddenPins'), counts.hiddenPins],
			[t('import.rowHiddenPeople'), counts.hiddenPeople]
		];
		return rows.filter(([, n]) => n > 0).map(([label, n, value = number(n)]) => ({ label, value }));
	}
	function pinsNote({ pins, newPins }: BackupPreview['counts']) {
		if (pins === 0) return t('import.noPins');
		if (newPins === pins) return t('import.allNew', { count: pins });
		if (newPins === 0) return t('import.noneNew', { count: pins });
		return t('import.someNew', { count: pins, new: newPins });
	}
	const isEmpty = (p: BackupPreview) => contents(p).length === 0 && (p.kind === 'collection' || Object.keys(p.data.settings).length === 0);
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
		<State error={failure} onretry={() => getCode(url)} />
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
		{#if problem}<div class="buttons"><Button kind="main" wide {busy} onclick={() => getLink(key)}>{t('all.tryAgain')}</Button></div>{/if}
	{/if}
	<div class="buttons"><Button wide onclick={reset}>{t('all.cancel')}</Button></div>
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
			<State error={failure} />
		{:else}
			<div class="buttons"><Button kind="main" wide onclick={() => getPins(share)}>{t('import.get', { count: share.ids.length })}</Button></div>
		{/if}
	{/if}
	<div class="buttons"><Button wide onclick={reset}>{t('all.cancel')}</Button></div>
{/snippet}

{#snippet pinsStep({ share, fetch }: At<'pins'>)}
	<section>
		{#if fetch.found.length > 0}<Swatches pins={fetch.found} />{/if}
		{#if !fetch.finished}
			<h2 class="type-heading"><bdi>{share.name}</bdi></h2>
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
		{:else if fetch.found.length > 0}
			<Field label={t('library.name')} bind:value={name} error={nameError} maxlength={100} autocapitalize="sentences" oninput={() => (nameError = null)} />
		{:else}
			<h2 class="type-heading"><bdi>{share.name}</bdi></h2>
		{/if}
		{#if fetch.finished || !fetch.running}
			<div class="facts">
				{#if fetch.finished}<p>{fetch.found.length === 0 ? t('import.foundNone') : t('import.found', { done: fetch.found.length, count: fetch.total + share.skipped })}</p>{/if}
				{#if fetch.gone > 0}<p>{t('import.gone', { count: fetch.gone })}</p>{/if}
				{#if fetch.unreadable > 0}<p>{t('import.unreadable', { count: fetch.unreadable })}</p>{/if}
				{#if share.skipped > 0}<p>{t('import.leftOut', { count: share.skipped })}</p>{/if}
			</div>
		{/if}
	</section>
	{#if fetch.error}<State error={fetch.error} onretry={() => fetch.start()} />{/if}
	<div class="buttons">
		{#if fetch.found.length > 0 && !fetch.running}
			<Button kind={fetch.finished ? 'main' : 'plain'} wide {busy} onclick={() => savePins(fetch)}>
				{t(fetch.finished ? 'import.save' : 'import.savePart', { count: fetch.found.length })}
			</Button>
		{/if}
		<Button wide onclick={reset}>{t('all.cancel')}</Button>
	</div>
{/snippet}

{#snippet fileStep({ preview }: At<'file'>)}
	<section>
		{#if preview.data.pins.length > 0}<Swatches pins={preview.data.pins.map((s) => s.pin)} />{/if}
		{#if isEmpty(preview)}
			<h2 class="type-heading">{t('import.empty')}</h2>
		{:else if preview.kind === 'collection'}
			<Field label={t('library.name')} bind:value={name} error={nameError} maxlength={100} autocapitalize="sentences" oninput={() => (nameError = null)} />
			<p>{pinsNote(preview.counts)}</p>
		{:else}
			<h2 class="type-heading">{t(preview.kind === 'backup' ? 'import.backup' : 'import.follows')}</h2>
			<dl>
				{#each contents(preview) as row (row.label)}
					<div><dt>{row.label}</dt><dd>{row.value}</dd></div>
				{/each}
			</dl>
			{#if Object.keys(preview.data.settings).length > 0}
				<Switch label={t('import.useLook')} sub={t('import.useLookText')} checked={useLook} onchange={(v) => (useLook = v)} />
			{/if}
			<p>{t('import.adds')}</p>
		{/if}
		{#if preview.rejected > 0}<p>{t('import.leftOut', { count: preview.rejected })}</p>{/if}
		{#if preview.data.pins.length > 0}
			<p class="note">{t('import.colors')}</p>
		{/if}
	</section>
	<div class="buttons">
		{#if !isEmpty(preview)}
			<Button kind="main" wide {busy} onclick={() => saveFile(preview)}>
				{t(preview.kind === 'collection' ? 'import.saveCollection' : 'import.all')}
			</Button>
		{/if}
		<Button wide onclick={reset}>{t('all.cancel')}</Button>
	</div>
{/snippet}

<Header title={t('place.import')} back={deeper ? reset : true} />
<main data-screen="import">
	{#if step.at === 'start'}
		<section>
			<h2 class="type-section">{t('import.link')}</h2>
			<p>{t('import.linkText')}</p>
			<Field label={t('import.field')} bind:value={field} error={fieldError} oninput={() => (fieldError = null)} onsubmit={read} />
			<Button kind="main" wide onclick={() => read(field)}>{t('import.continue')}</Button>
		</section>
		<section>
			<h2 class="type-section">{t('import.file')}</h2>
			<p>{t('import.fileText')}</p>
			<Button wide {busy} onclick={choose}>{t('import.choose')}</Button>
			{#if fileError}<p class="error type-small" role="alert">{fileError}</p>{/if}
		</section>
	{:else if step.at === 'shared'}
		{@render sharedStep(step)}
	{:else if step.at === 'code'}
		{@render codeStep(step)}
	{:else if step.at === 'share'}
		{@render shareStep(step)}
	{:else if step.at === 'pins'}
		{@render pinsStep(step)}
	{:else}
		{@render fileStep(step)}
	{/if}
</main>

<style>
	main {
		max-width: 36rem;
		padding-bottom: 32px;
	}
	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 16px;
		padding: 8px 16px 24px;
	}
	section p,
	dt {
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
	.facts:empty {
		display: none;
	}
	.buttons {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 8px;
		padding: 0 16px 8px;
	}
	dl div {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 2px 16px;
		padding-block: 8px;
	}
	dd {
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
</style>
