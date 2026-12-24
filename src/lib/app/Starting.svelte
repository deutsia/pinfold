<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import { onMount } from 'svelte';

	/** Opening takes a moment only when a large library is read or moved. Until then there is just the ground colour. */
	const SLOW_MS = 700;
	let slow = $state(false);

	onMount(() => {
		const timer = setTimeout(() => (slow = true), SLOW_MS);
		return () => clearTimeout(timer);
	});
</script>

{#if slow}
	<main>
		<p class="type-small" role="status">{t('trouble.opening')}</p>
		<span class="pf-wait"></span>
	</main>
{/if}

<style>
	main {
		position: fixed;
		inset: 0;
		display: grid;
		align-content: center;
		justify-items: center;
		gap: 12px;
		color: var(--ink-2);
	}
	span {
		width: 120px;
	}
</style>
