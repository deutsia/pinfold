<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { follows } from '$lib/data/follows.svelte.ts';
	import type { Follow } from '$lib/data/model.ts';
	import { Button } from '$lib/ui/index.ts';
	import { toggleFollow } from './shared.ts';

	let { follow }: { follow: Follow | null } = $props();
	const on = $derived(!!follow && follows.isFollowed(follow.key));
	let busy = $state(false);

	async function toggle() {
		if (!follow) return;
		busy = true;
		await toggleFollow(follow);
		busy = false;
	}
</script>

<Button kind={on ? 'plain' : 'main'} disabled={!follow} {busy} onclick={toggle}>
	<!-- As wide for one word as for the other, so that nothing around it moves. -->
	<span class="both">
		<span class={{ off: on }}>{t('board.follow')}</span>
		<span class={{ off: !on }}>{t('board.following')}</span>
	</span>
</Button>

<style>
	.both {
		display: grid;
		white-space: nowrap;
	}
	.both > span {
		grid-area: 1 / 1;
	}
	.off {
		visibility: hidden;
	}
</style>
