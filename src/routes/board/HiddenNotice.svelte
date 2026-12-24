<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import type { PersonRef } from '$lib/api/types.ts';
	import { hidden } from '$lib/data/hidden.svelte.ts';
	import { Button, toast } from '$lib/ui/index.ts';

	let { person }: { person: PersonRef } = $props();

	async function show() {
		const r = await hidden.unhide('person', person.username);
		if (!r.ok) toast(t('fail.notChanged'));
	}
</script>

<div role="status">
	<p class="type-section">{t('person.youHid', { name: person.name || person.username })}</p>
	<p class="more">{t('person.youHidText')}</p>
	<Button onclick={show}>{t('all.showAgain')}</Button>
</div>

<style>
	div {
		max-width: 32rem;
		padding: 24px 16px;
	}
	.more {
		margin: 8px 0 24px;
		color: var(--ink-2);
	}
</style>
