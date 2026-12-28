<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import { instanceOf, nameOf } from '../instance.ts';
	import { app } from './app.svelte.ts';

	/** Says where pictures come from, but only while that is not Pinterest. */
	const base = $derived(instanceOf(app.route?.config));
</script>

{#if base}<a class="type-small" href="/settings/instance"><bdi>{t('instance.through', { name: nameOf(base) })}</bdi></a>{/if}

<style>
	a {
		display: flex;
		align-items: center;
		min-height: 48px;
		padding-inline: calc(16px + var(--safe-start)) calc(16px + var(--safe-end));
		color: var(--ink-2);
		overflow-wrap: anywhere;
	}
	bdi {
		text-decoration: underline;
		text-underline-offset: 3px;
	}
</style>
