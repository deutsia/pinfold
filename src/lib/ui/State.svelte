<script lang="ts">
	import { sentences, t } from '../i18n/index.svelte.ts';
	import { TRY_MS } from '../api/new-try.ts';
	import type { ApiError } from '../api/types.ts';
	import { Device, Router, type RouteConfig } from '../native/index.ts';
	import { ART } from './art.ts';
	import Button from './Button.svelte';
	import { describe, lockedFor } from './failure.ts';
	import { fitWords } from './fit-words.ts';
	import Print from './Print.svelte';
	import { toast } from './toast.svelte.ts';
	import { askTurnOff } from './turn-off.svelte.ts';

	interface Props {
		error?: ApiError | null;
		/** One sentence, one more below it, and at most one action of its own. `plain`: the app does not urge anybody to take it. `print` puts a drawing above it, for a place that is still new. */
		empty?: { text: string; more?: string; print?: boolean; action?: string; plain?: boolean; onaction?: () => void; href?: string } | null;
		/** Offered with `empty` when there may be more to find. */
		onmore?: () => void;
		/** True draws the blocks of a picture grid, 'line' only the waiting line. */
		loading?: boolean | 'line';
		onretry?: () => unknown;
		/** Offered after 8 seconds of loading. */
		oncancel?: () => void;
		/** Names what the error is about, in a sentence of its own. */
		about?: string;
		/** One row, for a list whose items stay. */
		compact?: boolean;
		/** Only a tap tries again, because what is on the screen is replaced then. */
		byHand?: boolean;
	}
	let { error = null, empty = null, loading = false, onmore, onretry, oncancel, about, compact = false, byHand = false }: Props = $props();

	const SLOW_MS = 8000;
	const COLUMNS = [[1.32, 0.95, 1.5, 1.1], [1.02, 1.55, 1.2, 0.9]];

	/** Undefined until it is known who was asked. */
	let config = $state.raw<RouteConfig | null>();
	let slow = $state(false);
	let locked = $state(0);
	let trying = $state(false);
	const text = $derived(error && config !== undefined ? describe(error.kind, config) : null);

	$effect(() => {
		if (error) Router.getRoute().then((s) => (config = s.config), () => (config = null));
	});

	$effect(() => {
		slow = false;
		if (!loading) return;
		const timer = setTimeout(() => (slow = true), SLOW_MS);
		return () => clearTimeout(timer);
	});

	$effect(() => {
		const e = error;
		locked = e ? Math.ceil(lockedFor(e) / 1000) : 0;
		if (!e || locked === 0) return;
		const timer = setInterval(() => {
			locked = Math.ceil(lockedFor(e) / 1000);
			if (locked === 0) clearInterval(timer);
		}, 1000);
		return () => clearInterval(timer);
	});

	async function retry() {
		if (trying) return;
		trying = true;
		await Promise.allSettled([onretry?.(), new Promise((done) => setTimeout(done, TRY_MS))]);
		trying = false;
	}

	/** Then what was asked for is shown right here. */
	const turnOff = () => askTurnOff(() => onretry?.());

	async function copyDetails() {
		const about = await Device.info().catch(() => null);
		const details = [
			`Pinfold ${about?.version ?? 'unknown version'}`,
			`Android API ${about?.sdk ?? '?'}, WebView ${about?.webView ?? '?'}`,
			`Problem: ${error?.kind}, status ${error?.status}`
		].join('\n');
		try {
			await Device.copyText({ text: details });
			toast(t('trouble.detailsCopied'));
		} catch {
			toast(t('trouble.detailsFailed'));
		}
	}
</script>

<svelte:window
	ononline={() => {
		if (error?.kind === 'offline' && !byHand) void retry();
	}}
/>

{#if loading}
	<div class="loading">
		<p class="only-spoken" role="status">{t('all.loading')}</p>
		{#if loading === 'line'}
			<span class="pf-wait"></span>
		{/if}
		{#if slow}
			<div class="slow">
				<p>{t('all.stillLoading')}</p>
				{#if oncancel}<Button kind="quiet" onclick={oncancel}>{t('all.cancel')}</Button>{/if}
			</div>
		{/if}
		{#if loading === true}
			<div class="blocks" aria-hidden="true">
				{#each COLUMNS as column, c (c)}
					<div>
						{#each column as ratio, i (i)}<span class="pf-pulse" style:aspect-ratio="1 / {ratio}"></span>{/each}
					</div>
				{/each}
			</div>
		{/if}
	</div>
{:else if text && compact}
	<div class="compact" role="status">
		<p class="type-small">{text.short}</p>
		{#if onretry && text.remedies.includes('retry')}
			<Button kind="quiet" busy={trying} disabled={locked > 0} onclick={retry}>{t('all.tryAgain')}</Button>
		{:else if text.remedies.includes('off')}
			<Button kind="quiet" onclick={turnOff}>{t('instance.turnOff')}</Button>
		{:else if text.remedies.includes('instance')}
			<Button kind="quiet" href="/settings/instance">{t('fail.instanceSettings')}</Button>
		{:else if text.remedies.includes('choose')}
			<Button kind="quiet" href="/settings/instance">{t('fail.choose')}</Button>
		{/if}
	</div>
{:else if text}
	<div class="state" role="alert">
		<p class="type-heading" {@attach fitWords(text.title)}>{text.title}</p>
		<p class="more">{sentences(about ?? '', text.text)}</p>
		{#if text.remedies.length > 0}
			<div class="actions">
				{#if onretry && text.remedies.includes('retry')}
					<Button kind="main" busy={trying} disabled={locked > 0} onclick={retry}>
						{locked > 0 ? t('fail.retryIn', { seconds: locked }) : t('all.tryAgain')}
					</Button>
				{/if}
				{#if text.remedies.includes('instance')}
					<Button href="/settings/instance">{t('fail.instanceSettings')}</Button>
				{/if}
				{#if text.remedies.includes('off')}<Button onclick={turnOff}>{t('instance.turnOff')}</Button>{/if}
				{#if text.remedies.includes('choose')}<Button kind="main" href="/settings/instance">{t('fail.choose')}</Button>{/if}
				{#if text.remedies.includes('library')}<Button href="/library">{t('trouble.openLibrary')}</Button>{/if}
				{#if text.remedies.includes('details')}<Button onclick={copyDetails}>{t('all.copyDetails')}</Button>{/if}
			</div>
		{/if}
	</div>
{:else if empty}
	<div class="state" role="status">
		{#if empty.print}<span class="print"><Print art={ART.nature} folded /></span>{/if}
		<p class="type-heading" {@attach fitWords(empty.text)}>{empty.text}</p>
		{#if empty.more}<p class="more">{empty.more}</p>{/if}
		{#if empty.action || onmore}
			<div class="actions">
				{#if empty.action}<Button kind={empty.plain ? 'plain' : 'main'} href={empty.href} onclick={empty.onaction}>{empty.action}</Button>{/if}
				{#if onmore}<Button onclick={onmore}>{t('all.keepLooking')}</Button>{/if}
			</div>
		{/if}
	</div>
{/if}

<style>
	.state {
		max-width: 32rem;
		padding: 48px 16px 32px;
	}
	.print {
		display: grid;
		width: 7.5rem;
		aspect-ratio: 4 / 5;
		margin-bottom: 24px;
		--fold: 30px;
	}
	.more {
		margin-top: 8px;
		color: var(--ink-2);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 24px;
	}
	.compact,
	.slow {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		column-gap: 8px;
		min-height: 48px;
		padding-inline: 16px 8px;
		color: var(--ink-2);
	}
	.compact p {
		flex: 1 1 8rem;
		padding-block: 8px;
	}
	.blocks {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
		padding-inline: 8px;
	}
	.blocks div {
		display: grid;
		gap: 8px;
		align-content: start;
	}
	.blocks span {
		display: block;
		border-radius: 6px;
		background: var(--sunk);
	}
</style>
