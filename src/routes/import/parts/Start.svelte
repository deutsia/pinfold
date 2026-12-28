<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { library } from '$lib/data/library.svelte.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { Button, Field, fitWords } from '$lib/ui/index.ts';
	import { lastBackup, saveBackup, sendBackup } from '../../settings/files.ts';

	interface Props {
		field: string;
		fieldError: string | null;
		/** Lets the user pick a file. Says what was wrong with it, or null. */
		onfile: () => Promise<string | null>;
		onlink: (text: string) => void;
	}
	/** The first step: a backup on top, what others shared below. */
	let { field = $bindable(), fieldError = $bindable(), onfile, onlink }: Props = $props();

	const empty = $derived(library.pins.length === 0 && library.collections.length === 0);
	type Job = 'make' | 'send' | 'restore' | 'open';
	/** One system dialog at a time. */
	let busy = $state<Job | null>(null);
	let wrong = $state.raw<{ job: Job; text: string } | null>(null);

	async function run(job: Job, work: () => Promise<unknown>) {
		if (busy) return;
		busy = job;
		wrong = fieldError = null;
		const text = await work();
		if (typeof text === 'string') wrong = { job, text };
		busy = null;
	}
</script>

{#snippet fileButton(job: 'restore' | 'open', kind: 'main' | 'plain' | 'quiet', words: string)}
	<Button {kind} wide busy={busy === job} onclick={() => run(job, onfile)}>{words}</Button>
	{#if wrong?.job === job}<p class="error type-small" role="alert" {@attach (node) => node.scrollIntoView({ block: 'nearest' })}>{wrong.text}</p>{/if}
{/snippet}

<section>
	<h2 class="type-section" {@attach fitWords(t('backup.title'))}>{t('backup.title')}</h2>
	{#if empty}
		<p>{t('backup.restoreText')}</p>
		{@render fileButton('restore', 'main', t('backup.restore'))}
	{:else}
		<p>{t('backup.text')}</p>
		<Button kind="main" wide busy={busy === 'make'} onclick={() => run('make', saveBackup)}>{t('backup.make')}</Button>
		{#if settings.current.lastBackup > 0}
			<div class="last">
				<p role="status">{lastBackup()}</p>
				<Button kind="quiet" icon="share" busy={busy === 'send'} onclick={() => run('send', sendBackup)}>{t('backup.sendCopy')}</Button>
			</div>
		{/if}
		<p class="type-small">{t('backup.about')}</p>
		{@render fileButton('restore', 'plain', t('backup.restore'))}
	{/if}
</section>
<section>
	<h2 class="type-section" {@attach fitWords(t('place.import'))}>{t('place.import')}</h2>
	<p>{t('import.text')}</p>
	<Field label={t('import.field')} bind:value={field} error={fieldError} oninput={() => (fieldError = null)} onsubmit={onlink} />
	<Button wide onclick={() => onlink(field)}>{t('import.continue')}</Button>
	<p class="type-small">{t('import.boardTip')}</p>
	{@render fileButton('open', 'quiet', t('import.openFile'))}
</section>

<style>
	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 16px;
		padding: 8px 16px 24px;
	}
	p {
		color: var(--ink-2);
	}
	h2 + p {
		margin-top: -8px;
	}
	.last {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 12px;
		margin-block: -8px;
	}
	/* The words of the button line up with the edges of the text. */
	.last :global(button) {
		margin-inline: -8px;
	}
	.error {
		color: var(--danger);
		scroll-margin-bottom: calc(var(--safe-bottom) + 16px);
	}
</style>
