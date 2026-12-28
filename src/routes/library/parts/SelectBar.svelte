<script lang="ts" module>
	export interface Job { text: 'job.downloading' | 'job.adding'; done: number; total: number }
</script>

<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { Button, Icon, type IconName } from '$lib/ui/index.ts';

	interface Props {
		count: number;
		/** Every saved picture: taking one away from here unsaves it. */
		all: boolean;
		/** Work that is going on. It takes the place of the buttons. */
		job: Job | null;
		onadd: () => void;
		ondownload: () => void;
		onremove: () => void;
		onstop: () => void;
	}
	let { count, all, job, onadd, ondownload, onremove, onstop }: Props = $props();

	const actions: { icon: IconName; word: string; name: string; run: () => void }[] = $derived([
		{ icon: 'plus', word: t('select.add'), name: t('select.addLabel'), run: () => onadd() },
		{ icon: 'download', word: t('pin.download'), name: t('select.downloadLabel'), run: () => ondownload() },
		{ icon: 'delete', word: t(all ? 'pin.unsave' : 'select.remove'), name: t(all ? 'select.unsaveLabel' : 'select.removeLabel'), run: () => onremove() }
	]);
	let height = $state(0);

	// Messages have to sit above this bar, which lies over the main one.
	$effect(() => {
		document.body.style.setProperty('--bar-height', `${height}px`);
		return () => document.body.style.removeProperty('--bar-height');
	});
</script>

<div class="space" style:height="{height}px"></div>
<div class="bar selecting" role="toolbar" aria-label={t('select.bar')} bind:offsetHeight={height}>
	{#if job}
		<div class="job">
			<p role="status">{t(job.text, { number: Math.min(job.done + 1, job.total), total: job.total })}</p>
			<Button kind="quiet" onclick={onstop}>{t('all.stop')}</Button>
			<span class="line" style:transform="scaleX({job.done / job.total})"></span>
		</div>
	{:else}
		{#each actions as a (a.icon)}
			<button type="button" class="act" aria-label={a.name} disabled={count === 0} onclick={a.run}>
				<Icon name={a.icon} />
				<span>{a.word}</span>
			</button>
		{/each}
	{/if}
</div>

<style>
	/* This bar lies over the main one, which must not be reached behind it. */
	:global(body:has(.selecting) nav) {
		visibility: hidden;
	}
	.bar {
		position: fixed;
		inset: auto 0 0;
		z-index: calc(var(--layer-bar) + 1);
		display: flex;
		min-height: calc(65px + var(--safe-bottom));
		padding: 0 var(--safe-right) var(--safe-bottom) var(--safe-left);
		background: var(--raised);
		border-top: 1px solid var(--line);
	}
	.act {
		flex: 1;
		min-width: 0;
		min-height: 64px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		color: var(--ink);
		cursor: pointer;
	}
	.act:active {
		background: var(--sunk);
	}
	.act:focus-visible {
		outline-offset: -4px;
		border-radius: 10px;
	}
	.act:disabled {
		color: var(--ink-2);
		cursor: default;
	}
	.act:disabled :global(svg) {
		opacity: 0.6;
	}
	.act span {
		font-size: min(0.8125rem, 22px);
		line-height: calc(1.25 * var(--tall));
		font-weight: 600;
	}
	.job {
		position: relative;
		flex: 1;
		display: flex;
		align-items: center;
		gap: 8px;
		padding-inline: 16px 8px;
		font-variant-numeric: tabular-nums;
	}
	p {
		flex: 1;
	}
	.line {
		position: absolute;
		inset: -1px 0 auto;
		height: 2px;
		background: var(--accent);
		transform-origin: left;
	}
	:dir(rtl) > .line {
		transform-origin: right;
	}
	/* Sideways there is little height. */
	@media (max-height: 480px) {
		.act {
			min-height: 48px;
			flex-direction: row;
			gap: 10px;
		}
		.bar {
			min-height: calc(49px + var(--safe-bottom));
		}
	}
</style>
