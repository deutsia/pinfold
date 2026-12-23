<script lang="ts">
	import type { PersonRef } from '$lib/api/types.ts';
	import { Picture } from '$lib/ui/index.ts';

	/** A round profile picture on the first letter of the name. */
	let { person, size }: { person: PersonRef; size: number } = $props();
	const letter = $derived(Array.from(person.name || person.username)[0]?.toUpperCase() ?? '');
</script>

<span class="face" style:width="{size}px" style:height="{size}px" style:font-size="{size * 0.42}px" aria-hidden="true">
	{letter}
	{#if person.avatar}
		<span><Picture set={{ sizes: [{ url: person.avatar, w: 0, h: 0 }], original: null }} color="transparent" width={size} quiet /></span>
	{/if}
</span>

<style>
	.face {
		position: relative;
		flex: none;
		display: grid;
		place-items: center;
		border-radius: 50%;
		overflow: hidden;
		background: var(--sunk);
		color: var(--ink-2);
		font-weight: 600;
	}
	.face span {
		position: absolute;
		inset: 0;
	}
</style>
