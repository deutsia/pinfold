<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { PersonRef } from '../api/types.ts';
	import { personPath } from '../paths.ts';
	import Picture from './Picture.svelte';
	import Row from './Row.svelte';

	interface Props {
		person: PersonRef;
		/** Default: @name. */
		sub?: string;
		/** The second line says what went wrong. */
		problem?: boolean;
		href?: string;
		onclick?: () => void;
		/** A control after the row, such as "Follow". */
		end?: Snippet;
	}
	let { person, sub = `@${person.username}`, problem, href, onclick, end }: Props = $props();

	const name = $derived(person.name || person.username);
	const link = $derived(href ?? (onclick ? undefined : personPath(person.username)));
</script>

<Row title={name} {sub} {problem} href={link} {onclick} arrow={!!link && !end} {end}>
	{#snippet lead()}
		<span class="face type-label" aria-hidden="true">
			{Array.from(name)[0]?.toUpperCase() ?? ''}
			{#if person.avatar}
				<span><Picture set={{ sizes: [{ url: person.avatar, w: 0, h: 0 }], original: null }} color="transparent" width={44} quiet /></span>
			{/if}
		</span>
	{/snippet}
</Row>

<style>
	.face {
		position: relative;
		flex: none;
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		border-radius: 50%;
		overflow: hidden;
		background: var(--sunk);
		color: var(--ink-2);
	}
	.face span {
		position: absolute;
		inset: 0;
	}
</style>
