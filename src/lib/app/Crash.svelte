<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import { page } from '$app/state';
	import { Button } from '../ui/index.ts';
	import { copyDetails } from './details.ts';
	import { goBack, goToPlace, place } from './moves.svelte.ts';
	import Trouble from './Trouble.svelte';

	/** In place of one screen that stopped. The bar and the other screens go on working. */
	let { error, retry }: { error: unknown; retry: () => void } = $props();
</script>

<Trouble title={t('trouble.screen')} text={t('trouble.screenText')}>
	<Button kind="main" onclick={retry}>{t('all.tryAgain')}</Button>
	{#if place.canGoBack}<Button onclick={goBack}>{t('all.goBack')}</Button>{:else}<Button onclick={() => goToPlace('library')}>{t('trouble.openLibrary')}</Button>{/if}
	<Button onclick={() => copyDetails(`screen ${page.route.id}`, error)}>{t('all.copyDetails')}</Button>
</Trouble>
