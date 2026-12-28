<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import type { Collection } from '$lib/data/model.ts';
	import { Button, IconButton } from '$lib/ui/index.ts';
	import { endSaving, goOn, progressText, stopSaving, type Progress } from '../../board/save-board.svelte.ts';

	/** Above a collection that is still being filled from a board, or was stopped on the way. */
	let { collection, progress }: { collection: Collection; progress: Progress } = $props();
	const { id } = $derived(collection);
</script>

<div class="saving">
	<p class="type-small">{progressText(progress)}</p>
	<div class="buttons">
		{#if progress.running}
			<Button kind="quiet" onclick={() => stopSaving(id)}>{t('all.stop')}</Button>
		{:else}
			<Button kind="quiet" onclick={() => void goOn(id, true)}>{t('import.goOn')}</Button>
			<IconButton name="close" label={t('board.leaveIt')} onclick={() => void endSaving(id)} />
		{/if}
	</div>
	<span class="track"><span style:transform="scaleX({progress.total > 0 ? progress.number / progress.total : 0})"></span></span>
</div>

<style>
	.saving {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		column-gap: 8px;
		padding-inline: 16px 8px;
		margin-bottom: 16px;
	}
	p {
		color: var(--ink-2);
		font-variant-numeric: tabular-nums;
	}
	.buttons {
		display: flex;
		margin-inline-start: auto;
	}
	.track {
		flex: 1 0 100%;
		height: 2px;
		margin: 4px 8px 0 0;
		border-radius: 2px;
		overflow: hidden;
		background: var(--line);
	}
	.track span {
		display: block;
		height: 100%;
		background: var(--accent);
		transform-origin: left;
		transition: transform 220ms linear;
	}
	:dir(rtl) > .track span {
		transform-origin: right;
	}
</style>
