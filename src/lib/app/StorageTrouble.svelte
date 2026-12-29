<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import { eraseOldCopies } from '../data/migrate.ts';
	import { Device } from '../native/index.ts';
	import { Button, Confirm, toast } from '../ui/index.ts';
	import { app, boot } from './app.svelte.ts';
	import { copyDetails } from './details.ts';
	import OldLibrary from './OldLibrary.svelte';
	import Trouble from './Trouble.svelte';

	let erasing = $state(false);

	async function erase() {
		try {
			await Device.eraseAll();
			// On a phone the app has ended by now.
			eraseOldCopies();
			await boot();
		} catch {
			toast(t('trouble.eraseFailed'));
		}
	}
</script>

<Trouble
	title={t('trouble.storage')}
	text={t(app.full ? 'trouble.moveFull' : 'trouble.storageText')}
>
	<Button kind="main" onclick={() => boot()}>{t('all.tryAgain')}</Button>
	<Button onclick={() => copyDetails("storage can't be read")}>{t('all.copyDetails')}</Button>
	<!-- With full storage nothing is wrong with the library. -->
	{#if !app.full}<Button kind="danger" onclick={() => (erasing = true)}>{t('erase.everything')}</Button>{/if}
	{#snippet more()}
		<OldLibrary title={t('trouble.olderCopy')} text={t('trouble.olderCopyText')} />
	{/snippet}
</Trouble>
<Confirm
	open={erasing}
	title={t('trouble.eraseTitle')}
	text={t('trouble.eraseText')}
	action={t('erase.everything')}
	danger
	onconfirm={erase}
	onclose={() => (erasing = false)}
/>
