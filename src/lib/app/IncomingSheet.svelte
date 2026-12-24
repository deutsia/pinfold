<script lang="ts">
		import { ApiError } from '../api/types.ts';
	import { t, type Key } from '../i18n/index.svelte.ts';
	import { Button, describe, Sheet } from '../ui/index.ts';
	import { app } from './app.svelte.ts';
	import { incoming, lookUp, type Preview } from './incoming.svelte.ts';
	import { openScreen } from './moves.svelte.ts';

	const TITLES = { pin: 'link.askPin', board: 'link.askBoard', profile: 'link.askProfile', search: 'link.askSearch' } as const satisfies Record<string, Key>;

	let running = $state.raw<AbortController | null>(null);
	let problem = $state<string | null>(null);

	// The sheet keeps its words while it slides out.
	let last: Preview | null = null;
	const shown = $derived(incoming.preview ? (last = incoming.preview) : last);
	const title = $derived(
		t(shown?.kind === 'target' ? TITLES[shown.target.kind] : shown?.kind === 'short' ? 'link.askShort' : 'link.askSearch')
	);
	const what = $derived.by(() => {
		if (!shown) return '';
		if (shown.kind === 'short') return shown.url.replace('https://', '');
		if (shown.kind === 'words') return shown.words;
		const { target } = shown;
		switch (target.kind) {
			case 'pin':
				return t('link.pinNumber', { number: target.id });
			case 'board':
				return t('link.boardBy', { board: target.slug.replaceAll('-', ' '), name: target.username });
			case 'profile':
				return target.username;
			case 'search':
				return target.query;
		}
	});

	$effect(() => {
		// Another link, or none: what was asked for the last one no longer matters.
		void incoming.preview;
		return () => {
			running?.abort();
			running = null;
			problem = null;
		};
	});

	const close = () => incoming.show(null);

	function open() {
		const p = incoming.preview;
		close();
		if (p && p.kind !== 'short') void openScreen(p.path);
	}

	async function find() {
		const p = incoming.preview;
		if (p?.kind !== 'short') return;
		const job = (running = new AbortController());
		problem = null;
		try {
			const found = await lookUp(p.url, job.signal);
			if (job.signal.aborted) return;
			if (found) incoming.show(found);
			else problem = t('link.noTarget');
		} catch (e) {
			if (job.signal.aborted) return;
			const kind = e instanceof ApiError ? e.kind : 'unreadable';
			problem = kind === 'not-on-route' ? t('link.notWithInstance') : describe(kind, app.route?.config).title;
		} finally {
			if (running === job) running = null;
		}
	}
</script>

<Sheet open={incoming.preview !== null} {title} onclose={close}>
	{#if shown}
		<p class="what" dir="auto">{what}</p>
		<p class="type-small note">
			{#if shown.kind === 'short'}
				{t('link.shortNote')}
			{:else}
				{t('link.fromApp')}
			{/if}
		</p>
		{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
		<div class="buttons">
			{#if shown.kind === 'short'}
				<Button kind="main" wide busy={running !== null} onclick={find}>{t(problem ? 'all.tryAgain' : 'link.lookUp')}</Button>
			{:else}
				<Button kind="main" wide onclick={open}>
					{t(shown.kind === 'words' || shown.target.kind === 'search' ? 'search.action' : 'all.open')}
				</Button>
			{/if}
			<Button wide onclick={close}>{t('all.notNow')}</Button>
		</div>
	{/if}
</Sheet>

<style>
	.what {
		max-height: 9rem;
		overflow-y: auto;
		padding: 12px 14px;
		border-radius: 10px;
		background: var(--sunk);
		overflow-wrap: anywhere;
	}
	.note {
		margin-top: 12px;
		color: var(--ink-2);
	}
	.problem {
		margin-top: 12px;
		color: var(--danger);
	}
	.buttons {
		display: grid;
		gap: 8px;
		margin-top: 20px;
	}
</style>
