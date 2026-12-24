<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { page } from '$app/state';
	import { goBack, goToPlace, place } from '$lib/app/index.ts';
	import { copyDetails } from '$lib/app/details.ts';
	import Trouble from '$lib/app/Trouble.svelte';
	import { Button } from '$lib/ui/index.ts';

	const missing = $derived(page.status === 404);
</script>

<Trouble
	title={t(missing ? 'trouble.missing' : 'trouble.noOpen')}
	text={missing ? undefined : t('trouble.noOpenText')}
>
	{#if !missing && place.canGoBack}<Button kind="main" onclick={goBack}>{t('all.goBack')}</Button>{/if}
	<Button kind={missing || !place.canGoBack ? 'main' : 'plain'} onclick={() => goToPlace('home')}>{t('trouble.goHome')}</Button>
	{#if !missing}<Button onclick={() => copyDetails(`screen status ${page.status}`)}>{t('all.copyDetails')}</Button>{/if}
</Trouble>
