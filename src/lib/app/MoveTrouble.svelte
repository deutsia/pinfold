<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import { Button } from '../ui/index.ts';
	import { app, boot } from './app.svelte.ts';
	import OldLibrary from './OldLibrary.svelte';
	import Trouble from './Trouble.svelte';

	const full = $derived(app.report?.reason === 'full');
</script>

<Trouble
	title={t('trouble.moveTitle')}
	text={t(full ? 'trouble.moveFull' : 'trouble.moveFailed')}
>
	<Button kind="main" onclick={() => boot()}>{t('all.tryAgain')}</Button>
	<Button onclick={() => boot({ skipMove: true })}>{t('trouble.moveSkip')}</Button>
	{#snippet more()}
		<OldLibrary title={t('trouble.before')} text={t('trouble.beforeText')} />
	{/snippet}
</Trouble>
