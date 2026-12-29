<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { t } from '$lib/i18n/index.svelte.ts';
	import { mayAskPinterest, screenKey } from '$lib/app/index.ts';
	import { Confirm, turnOffQuestion } from '$lib/ui/index.ts';
	import { instances } from './instances.svelte.ts';

	/** The question of the switch, on the screen that needs the instance off. */
	const { then } = $derived(turnOffQuestion);

	// A link from another app can open another screen meanwhile, and the question was not about that one.
	afterNavigate(turnOffQuestion.close);

	async function turnOff() {
		const show = then;
		// This screen goes on by itself. The ones behind it ask first.
		const takeBack = mayAskPinterest(screenKey());
		if (await instances.turnOff()) void show?.();
		else takeBack();
	}
</script>

<Confirm
	open={then !== null}
	title={t('instance.offTitle')}
	text={t('instance.offText')}
	action={t('all.turnOff')}
	onconfirm={turnOff}
	onclose={turnOffQuestion.close}
/>
