<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { history } from '$lib/data/history.svelte.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { Confirm, Row, Sheet } from '$lib/ui/index.ts';
	import { keepOf, keepOptions, keepPatch, keepViewed, type Keep } from './change.ts';

	interface Props {
		open: boolean;
		onclose: () => void;
		/** Offers to turn it off as well. */
		canStop?: boolean;
	}
	/** How long Recently viewed keeps pictures. */
	let { open, onclose, canStop = false }: Props = $props();

	let asking = $state(false);

	function choose(keep: Keep) {
		onclose();
		if (keep === keepOf(settings.current)) return;
		// They go when the app closes, and Undo is gone by then.
		if (keep === 'session' && history.entries.length > 0) asking = true;
		else void keepViewed(keepPatch(keep));
	}
	function stop() {
		onclose();
		void keepViewed({ history: 'off' });
	}
</script>

<Sheet {open} title={t('recent.howLong')} {onclose}>
	{#each keepOptions() as { value, label } (value)}
		<Row title={label} checked={value === keepOf(settings.current)} onclick={() => choose(value)} />
	{/each}
	{#if canStop}<Row title={t('recent.turnOff')} onclick={stop} />{/if}
</Sheet>
<Confirm
	open={asking}
	title={t('privacy.keepSession')}
	text={t('privacy.keepSessionText', { count: history.entries.length })}
	action={t('privacy.keepSessionAction')}
	danger
	onconfirm={() => keepViewed(keepPatch('session'))}
	onclose={() => (asking = false)}
/>
