<script lang="ts" module>
	export interface Job { done: number; total: number }
</script>

<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { BarBelow, Button, Icon, type IconName } from '$lib/ui/index.ts';

	interface Props {
		count: number;
		/** Every saved picture: taking one away from here unsaves it, and it cannot be moved. */
		all: boolean;
		/** Work that is going on. It takes the place of the buttons. */
		job: Job | null;
		onadd: () => void;
		onmove: () => void;
		ondownload: () => void;
		onremove: () => void;
		onstop: () => void;
	}
	let { count, all, job, onadd, onmove, ondownload, onremove, onstop }: Props = $props();

	interface Action { icon: IconName; word: string; name: string; run: () => void }
	const actions: Action[] = $derived([
		{ icon: 'plus', word: t(all ? 'select.add' : 'select.alsoAdd'), name: t(all ? 'select.addLabel' : 'select.alsoAddLabel'), run: () => onadd() },
		...(all ? [] : [{ icon: 'move' as const, word: t('select.move'), name: t('select.moveLabel'), run: () => onmove() }]),
		{ icon: 'download', word: t('pin.download'), name: t('select.downloadLabel'), run: () => ondownload() },
		{ icon: all ? 'delete' : 'close', word: t(all ? 'pin.unsave' : 'select.remove'), name: t(all ? 'select.unsaveLabel' : 'select.removeLabel'), run: () => onremove() }
	]);
	/** Where four words have no room in a row, they stand two by two. */
	const groups = $derived(all ? [actions] : [actions.slice(0, 2), actions.slice(2)]);
</script>

<BarBelow label={t('select.bar')}>
	{#if job}
		<div class="job">
			<p role="status">{t('job.downloading', { number: Math.min(job.done + 1, job.total), total: job.total })}</p>
			<Button kind="quiet" onclick={onstop}>{t('all.stop')}</Button>
			<span class="line" style:transform="scaleX({job.done / job.total})"></span>
		</div>
	{:else}
		{#each groups as group (group[0].icon)}
			<div class="group">
				{#each group as a (a.icon)}
					<button type="button" class="act" aria-label={a.name} disabled={count === 0} onclick={a.run}>
						<Icon name={a.icon} />
						<span>{a.word}</span>
					</button>
				{/each}
			</div>
		{/each}
	{/if}
</BarBelow>

<style>
	.group {
		flex: 1 1 9em;
		display: flex;
		font-size: min(0.8125rem, 22px);
	}
	.act {
		flex: 1;
		padding-inline: 4px;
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
	}
</style>
