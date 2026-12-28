<script lang="ts">
	import type { Snippet } from 'svelte';
	import { fitWords } from './fit-words.ts';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	interface Props {
		title: string;
		sub?: string | null;
		/** The second line says what went wrong. */
		problem?: boolean;
		icon?: IconName;
		/** A link, a button or, with neither, plain text. A link can run something before it is followed. */
		href?: string;
		onclick?: () => void;
		/** Arrow at the end. On by default for links. */
		arrow?: boolean;
		danger?: boolean;
		/** It can't be tapped now. The second line says why. */
		disabled?: boolean;
		/** Marks the row as chosen and shows a check. Turns the button into a toggle. */
		checked?: boolean;
		/** Draws a box for the check, so that an empty one can be seen too. */
		box?: boolean;
		/** Replaces the title, for text with marked parts. The title stays the name. */
		words?: Snippet;
		/** Before the text, such as a picture. */
		lead?: Snippet;
		/** A control of its own after the row, such as a remove button. */
		end?: Snippet;
	}
	let { title, sub, problem = false, icon, href, onclick, arrow = !!href, danger = false, disabled = false, checked, box = false, words, lead, end }: Props = $props();
</script>

{#snippet inside()}
	{#if lead}{@render lead()}{:else if icon}<span class="icon"><Icon name={icon} size={22} /></span>{/if}
	<span class="text">
		<span class="title type-body" {@attach fitWords(title)}>{#if words}{@render words()}{:else}<bdi>{title}</bdi>{/if}</span>
		{#if sub}<span class={['sub type-small', { problem }]} {@attach fitWords(sub)}><bdi>{sub}</bdi></span>{/if}
	</span>
	{#if box}<span class={['box', { on: checked }]}>{#if checked}<Icon name="check" size={18} />{/if}</span>
	{:else if checked}<span class="tick"><Icon name="check" /></span>{/if}
	{#if arrow}<span class="icon"><Icon name="next" size={20} /></span>{/if}
{/snippet}

<div class={['row', { two: sub, danger }]}>
	{#if href}
		<a class="main" {href} {onclick}>{@render inside()}</a>
	{:else if onclick}
		<button type="button" class="main" {onclick} {disabled} aria-pressed={checked}>{@render inside()}</button>
	{:else}
		<div class="main">{@render inside()}</div>
	{/if}
	{@render end?.()}
</div>

<style>
	.row {
		display: flex;
		align-items: center;
		min-height: 56px;
	}
	.two {
		min-height: 64px;
	}
	.main {
		flex: 1;
		min-width: 0;
		align-self: stretch;
		display: flex;
		align-items: center;
		gap: 14px;
		padding-block: 8px;
		text-align: start;
		color: var(--ink);
		text-decoration: none;
	}
	.main:is(a, button) {
		cursor: pointer;
		/* The pressed colour reaches the edge of the page. */
		margin-inline: -16px;
		padding-inline: 16px;
		transition: background-color 80ms linear;
	}
	.main:is(a, button):active {
		background: var(--sunk);
	}
	.main:disabled {
		color: var(--ink-2);
		cursor: default;
	}
	.main:disabled:active {
		background: none;
	}
	.main:not(:last-child) {
		margin-inline-end: 0;
	}
	.main:focus-visible {
		outline-offset: -4px;
		border-radius: 10px;
	}
	.text {
		flex: 1;
		min-width: 0;
	}
	.title,
	.sub {
		display: block;
	}
	.sub,
	.icon {
		color: var(--ink-2);
	}
	.tick {
		color: var(--accent);
	}
	.box {
		flex: none;
		display: grid;
		place-items: center;
		width: 26px;
		height: 26px;
		border: 2px solid var(--edge);
		border-radius: 5px;
	}
	.on {
		border-color: var(--accent);
		background: var(--accent);
		color: var(--on-accent);
	}
	.problem,
	.danger .main,
	.danger .icon {
		color: var(--danger);
	}
</style>
