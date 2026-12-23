<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { ApiError } from '$lib/api/types.ts';
	import { applyBackup, type BackupPreview } from '$lib/data/backup.ts';
	import { parseImportField, type LegacyShare } from '$lib/data/legacy.ts';
	import { library } from '$lib/data/library.svelte.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { Router, type RouteConfig } from '$lib/native/index.ts';
	import { applyAppearance, Button, Field, Header, notSaved, overlay, State, Switch, toast } from '$lib/ui/index.ts';
	import Gate from '../../library/parts/Gate.svelte';
	import { collectionHref, freeName, nameProblem, number, pinCount } from '../../library/parts/local.ts';
	import { PinFetch } from './pin-fetch.svelte.ts';
	import { getOldShare, ImportProblem, pickFile, whoSees, type Found } from './read.ts';
	import Swatches from './Swatches.svelte';

	let { incoming }: { incoming: string } = $props();

	type Step =
		| { at: 'start' }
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
	let route = $state.raw<RouteConfig | null>(null);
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
		route = state?.config ?? null;
		canFetch = !!state?.config && state.config.mode !== 'instance';
		if (!canFetch) failure = new ApiError(state?.config ? 'not-on-route' : 'route-blocked');
	}

	function read(text: string) {
		fieldError = fileError = null;
		const known = parseImportField(text);
		if (known?.kind === 'legacy-code') void askFirst({ at: 'code', code: known.code, url: known.url });
		else if (known?.kind === 'legacy-share') void askFirst({ at: 'share', share: known.share });
		else {
			field = text.slice(0, 2000);
			fieldError =
				known?.kind === 'pinterest'
					? 'This link leads to Pinterest, not to a collection. Paste it in Search to open it.'
					: text.trim() === ''
						? 'Paste a link or a code first.'
						: 'Pinfold does not know this link or code.';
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
			fileError = e instanceof ImportProblem ? e.message : 'The file could not be opened. Try again.';
		}
		busy = false;
	}

	async function getCode(url: string) {
		const mine = (running = new AbortController());
		busy = true;
		problem = failure = null;
		try {
			const share = await getOldShare(url, mine.signal);
			if (mine.signal.aborted) return;
			busy = false;
			getPins(share);
		} catch (e) {
			if (mine.signal.aborted) return;
			busy = false;
			if (e instanceof ApiError) failure = e;
			else problem = e instanceof ImportProblem ? e.message : 'That did not work. Try again.';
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
		toast(`${name.trim()} is in your library, with ${pinCount(fetch.found.length)}`);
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
		applyAppearance(settings.current);
		toast(one ? `${name.trim()} is in your library` : 'The file is imported');
		await leave(one ? collectionHref(data.collections[0].id) : '/library');
	}

	const many = (n: number, one: string, more: string) => `${number(n)} ${n === 1 ? one : more}`;
	const leftOut = (n: number) => `${many(n, 'entry', 'entries')} ${n === 1 ? 'is' : 'are'} not usable and will be left out.`;

	function contents({ counts }: BackupPreview): { label: string; value: string }[] {
		const rows: [string, number, string?][] = [
			['Pins', counts.pins, counts.newPins === counts.pins ? undefined : `${number(counts.newPins)} new`],
			['Collections', counts.collections],
			['Followed', counts.follows],
			['Hidden pins', counts.hiddenPins],
			['Hidden people', counts.hiddenPeople]
		];
		return rows.filter(([, n]) => n > 0).map(([label, n, extra]) => ({ label, value: number(n) + (extra ? `, ${extra}` : '') }));
	}
	function pinsNote({ pins, newPins }: BackupPreview['counts']) {
		if (pins === 0) return 'No pins in it.';
		if (newPins === pins) return `${pinCount(pins)}, ${pins === 1 ? 'not in your library yet' : 'none of them in your library yet'}.`;
		if (newPins === 0) return `${pinCount(pins)}, ${pins === 1 ? 'already in your library' : 'all already in your library'}.`;
		return `${pinCount(pins)}, ${number(newPins)} of them new to your library.`;
	}
	const isEmpty = (p: BackupPreview) => contents(p).length === 0 && (p.kind === 'collection' || Object.keys(p.data.settings).length === 0);
</script>

{#snippet codeStep({ code, url }: At<'code'>)}
	<section>
		<h2 class="type-heading">Get this collection?</h2>
		<p>The code <b class="code">{code}</b> stands for a collection on paste.rs, a public website. Pinfold gets the list there and then asks Pinterest for each pin.</p>
		{#if canFetch}
			<p class="note">{whoSees(route)}</p>
		{/if}
		{#if problem}<p class="error" role="alert">{problem}</p>{/if}
	</section>
	{#if failure}
		<State error={failure} onretry={() => getCode(url)} />
	{:else}
		<div class="buttons"><Button kind="main" wide {busy} onclick={() => getCode(url)}>{problem ? 'Try again' : 'Get the collection'}</Button></div>
	{/if}
	<div class="buttons"><Button wide onclick={reset}>Do not import</Button></div>
{/snippet}

{#snippet shareStep({ share }: At<'share'>)}
	<section>
		<h2 class="type-heading">{share.name}</h2>
		{#if share.ids.length === 0}
			<p>None of the pins in this collection can be loaded from Pinterest.</p>
		{:else}
			<p>{pinCount(share.ids.length)}. The code only has their numbers, so Pinfold has to ask Pinterest for each one.</p>
			{#if share.skipped > 0}<p>{leftOut(share.skipped)}</p>{/if}
		{/if}
	</section>
	{#if share.ids.length > 0}
		{#if failure}
			<State error={failure} />
		{:else}
			<div class="buttons"><Button kind="main" wide onclick={() => getPins(share)}>Get {pinCount(share.ids.length)}</Button></div>
		{/if}
	{/if}
	<div class="buttons"><Button wide onclick={reset}>Do not import</Button></div>
{/snippet}

{#snippet pinsStep({ share, fetch }: At<'pins'>)}
	<section>
		{#if fetch.found.length > 0}<Swatches pins={fetch.found} />{/if}
		{#if !fetch.finished}
			<h2 class="type-heading">{share.name}</h2>
			<div>
				<p class="count" role="status">{number(fetch.done)} of {pinCount(fetch.total)}</p>
				<div class="track"><span style:transform="scaleX({fetch.done / fetch.total})"></span></div>
			</div>
			{#if fetch.running}
				<p>Pinfold asks for one pin at a time. Nothing is saved yet.</p>
				<Button wide onclick={() => fetch.stop()}>Stop</Button>
			{:else if !fetch.error}
				<p>Stopped. Nothing is saved yet.</p>
				<Button wide onclick={() => fetch.start()}>Go on</Button>
			{/if}
		{:else if fetch.found.length > 0}
			<Field label="Name of the collection" bind:value={name} error={nameError} maxlength={100} oninput={() => (nameError = null)} />
		{:else}
			<h2 class="type-heading">{share.name}</h2>
		{/if}
		{#if fetch.finished || !fetch.running}
			<div class="facts">
				{#if fetch.finished}<p>{fetch.found.length === 0 ? 'None of the pins could be found.' : `Found ${number(fetch.found.length)} of ${pinCount(fetch.total + share.skipped)}.`}</p>{/if}
				{#if fetch.gone > 0}<p>{many(fetch.gone, 'pin is', 'pins are')} no longer on Pinterest.</p>{/if}
				{#if fetch.unreadable > 0}<p>{many(fetch.unreadable, 'pin', 'pins')} could not be read.</p>{/if}
				{#if share.skipped > 0}<p>{leftOut(share.skipped)}</p>{/if}
			</div>
		{/if}
	</section>
	{#if fetch.error}<State error={fetch.error} onretry={() => fetch.start()} />{/if}
	<div class="buttons">
		{#if fetch.found.length > 0 && !fetch.running}
			<Button kind={fetch.finished ? 'main' : 'plain'} wide {busy} onclick={() => savePins(fetch)}>
				Save {pinCount(fetch.found.length)}{fetch.finished ? '' : ' and leave out the rest'}
			</Button>
		{/if}
		<Button wide onclick={reset}>Do not import</Button>
	</div>
{/snippet}

{#snippet fileStep({ preview }: At<'file'>)}
	<section>
		{#if preview.data.pins.length > 0}<Swatches pins={preview.data.pins.map((s) => s.pin)} />{/if}
		{#if isEmpty(preview)}
			<h2 class="type-heading">There is nothing in this file.</h2>
		{:else if preview.kind === 'collection'}
			<Field label="Name of the collection" bind:value={name} error={nameError} maxlength={100} oninput={() => (nameError = null)} />
			<p>{pinsNote(preview.counts)}</p>
		{:else}
			<h2 class="type-heading">{preview.kind === 'backup' ? 'A Pinfold backup' : 'Who and what you followed'}</h2>
			<dl>
				{#each contents(preview) as row (row.label)}
					<div><dt>{row.label}</dt><dd>{row.value}</dd></div>
				{/each}
			</dl>
			{#if Object.keys(preview.data.settings).length > 0}
				<Switch label="Use its look and filters" sub="Theme, picture size and filters replace yours" checked={useLook} onchange={(v) => (useLook = v)} />
			{/if}
			<p>This adds to what you have. Nothing is removed.</p>
		{/if}
		{#if preview.rejected > 0}<p>{leftOut(preview.rejected)}</p>{/if}
		{#if preview.data.pins.length > 0}
			<p class="note">These are the colours of the pins. The pictures load from Pinterest when you look at them in your library.</p>
		{/if}
	</section>
	<div class="buttons">
		{#if !isEmpty(preview)}
			<Button kind="main" wide {busy} onclick={() => saveFile(preview)}>
				{preview.kind === 'collection' ? 'Save the collection' : 'Import all of it'}
			</Button>
		{/if}
		<Button wide onclick={reset}>Do not import</Button>
	</div>
{/snippet}

<Header title="Import" back={deeper ? reset : true} />
<main data-screen="import">
	<Gate>
		{#if step.at === 'start'}
			<section>
				<h2 class="type-section">From a file</h2>
				<p>A collection somebody shared with you, or your own backup. You see what is in it before anything is saved.</p>
				<Button kind="main" wide {busy} onclick={choose}>Choose a file</Button>
				{#if fileError}<p class="error type-small" role="alert">{fileError}</p>{/if}
			</section>
			<section>
				<h2 class="type-section">From an older Pinfold</h2>
				<p>Older versions shared collections as a link or a code.</p>
				<Field label="Link or code" bind:value={field} error={fieldError} oninput={() => (fieldError = null)} onsubmit={read} />
				<Button wide onclick={() => read(field)}>Continue</Button>
			</section>
		{:else if step.at === 'code'}
			{@render codeStep(step)}
		{:else if step.at === 'share'}
			{@render shareStep(step)}
		{:else if step.at === 'pins'}
			{@render pinsStep(step)}
		{:else}
			{@render fileStep(step)}
		{/if}
	</Gate>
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
		padding-block: 14px;
		border-bottom: 1px solid var(--line);
	}
	dd {
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
</style>
