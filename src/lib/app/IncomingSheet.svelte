<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import { Button, Sheet } from '../ui/index.ts';
	import { incoming } from './incoming.svelte.ts';
	import { openScreen } from './moves.svelte.ts';

	// The sheet keeps its words while it slides out.
	let words = $state('');
	$effect(() => {
		if (incoming.asked) words = incoming.asked.words;
	});

	function search() {
		const path = incoming.asked?.path;
		incoming.close();
		if (path) void openScreen(path);
	}
</script>

<Sheet open={incoming.asked !== null} title={t('link.askSearch')} onclose={incoming.close}>
	<p class="what" dir="auto">{words}</p>
	<p class="type-small note">{t('link.fromApp')}</p>
	<div class="buttons">
		<Button kind="main" wide onclick={search}>{t('search.action')}</Button>
		<Button wide onclick={incoming.close}>{t('all.notNow')}</Button>
	</div>
</Sheet>

<style>
	.what {
		max-height: 9rem;
		overflow-y: auto;
		padding: 12px 14px;
		border-radius: 10px;
		background: var(--sunk);
		overflow-wrap: anywhere;
	}
	.note {
		margin-top: 12px;
		color: var(--ink-2);
	}
	.buttons {
		display: grid;
		gap: 8px;
		margin-top: 20px;
	}
</style>
