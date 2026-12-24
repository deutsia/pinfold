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

<Button kind={on ? 'plain' : 'main'} icon={on ? 'check' : undefined} disabled={!follow} {busy} onclick={toggle}>
	{t(on ? 'board.following' : 'board.follow')}
</Button>
