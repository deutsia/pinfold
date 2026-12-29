<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import { followName, follows } from '../data/follows.svelte.ts';
	import type { Follow } from '../data/model.ts';
	import Button from './Button.svelte';
	import { toggleFollow } from './follow.ts';
	import Icon from './Icon.svelte';

	interface Props {
		/** Null while it is not known yet. */
		follow: Follow | null;
		/** head: the one important action of the page. line: beside a sentence. list: in the list of what is followed. */
		kind?: 'head' | 'line' | 'list';
		/** The list it is in. Following again keeps the place there. */
		order?: Follow[];
	}
	let { follow, kind = 'head', order }: Props = $props();

	const on = $derived(!!follow && follows.isFollowed(follow.key));
	const list = $derived(kind === 'list');
	const label = $derived(follow ? t(!on ? 'follow.start' : list ? 'follow.stop' : 'follow.isOn', { name: followName(follow) }) : undefined);
	let busy = $state(false);

	async function toggle() {
		if (!follow) return;
		busy = true;
		await toggleFollow(follow, !list, order);
		busy = false;
	}
</script>

<div class={{ on, list }}>
	<Button kind={!on ? (kind === 'head' ? 'main' : 'plain') : list ? 'quiet' : 'plain'} disabled={!follow} {busy} aria-label={label} onclick={toggle}>
		<!-- As wide for one word as for the other, so that nothing around it moves. -->
		<span class="both">
			<span class={{ off: on }}>{t('board.follow')}</span>
			<span class={{ off: !on }}>
				{#if list}{t('board.unfollow')}{:else}<Icon name="check" size={18} />{t('board.following')}{/if}
			</span>
		</span>
	</Button>
</div>

<style>
	div {
		flex: none;
		max-width: 100%;
	}
	.both {
		display: grid;
	}
	.both > span {
		grid-area: 1 / 1;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
	}
	.off {
		visibility: hidden;
	}
	.on:not(.list) :global(.button) {
		border-color: transparent;
		background: var(--sunk);
	}
	/* Beside a name there is little room. */
	div :global(.button) {
		max-width: 100%;
		padding-inline: 16px;
	}
	.list :global(.button) {
		padding-inline: 14px;
	}
	.list.on :global(.button) {
		color: var(--ink-2);
	}
</style>
