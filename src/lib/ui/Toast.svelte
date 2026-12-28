<script lang="ts">
	import { sentences, t } from '../i18n/index.svelte.ts';
	import { untrack } from 'svelte';
	import IconButton from './IconButton.svelte';
	import { dim } from './motion.ts';
	import { overlay } from './overlay.svelte.ts';
	import Thumb from './Thumb.svelte';
	import { messages } from './toast.svelte.ts';

	const GAP = 8;

	const message = $derived(messages.current);
	let spoken = $state('');
	let bar = $state<HTMLElement>();
	/** How far it stands above its usual place. */
	let lift = $state(0);

	// A live region only speaks what changes after it is in the page.
	$effect(() => {
		const action = message?.action?.label;
		const text = message ? (message.sub ? sentences(message.text.replace(/([^.。।។])$/, '$1.'), message.sub) : message.text) : '';
		const all = action ? t('all.withAction', { message: text.replace(/[.。।။]$/, ''), action }) : text;
		const wait = setTimeout(() => (spoken = all), 60);
		return () => clearTimeout(wait);
	});
	$effect(() => messages.check());
	/** A text that would be cut, or break a word, takes the room beside it, and the buttons go below. Then it is shown whole. */
	function uncut(text: HTMLElement) {
		text.style.overflowWrap = 'normal';
		const broken = text.scrollWidth > text.clientWidth;
		text.style.overflowWrap = '';
		if (!broken && text.scrollHeight <= text.clientHeight + 1) return;
		const all = text.parentElement!;
		all.style.flexBasis = '12rem';
		for (const name of ['-webkit-line-clamp', 'line-clamp']) text.style.setProperty(name, 'none');
		// The pictures can be left alone in a row above it.
		const pins = all.previousElementSibling as HTMLElement | null;
		if (pins && pins.offsetTop + pins.offsetHeight <= all.offsetTop) pins.style.marginTop = '12px';
	}
	$effect(() => {
		if (overlay.depth > 0) untrack(messages.pass);
	});
	// An open sheet leaves this much room at its lower end, so that the message covers none of its rows.
	// Set on the body, because the bar for selected pictures sets its height there.
	$effect(() => {
		if (!bar) return;
		const { style } = document.body;
		style.setProperty('--message-space', `calc(${bar.offsetHeight + 2 * GAP}px + max(var(--message-floor, 0px), var(--safe-bottom)))`);
		return () => style.removeProperty('--message-space');
	});
	/**
	 * The title and the buttons of a picture stay in sight: where the message would cover them it stands above them.
	 * Where that leaves no room, the title inside of them comes next.
	 */
	function place() {
		lift = 0;
		if (!bar || overlay.covered) return;
		// Measured without the lift.
		const { offsetTop: top, offsetHeight: height } = bar;
		for (const node of document.querySelectorAll('[data-keep-clear]')) {
			const clear = node.getBoundingClientRect();
			if (clear.bottom <= top || clear.top >= top + height) return;
			// Not above the buttons at the top of the screen.
			if (clear.top - GAP - height < 64) continue;
			lift = top + height + GAP - clear.top;
			return;
		}
	}
	$effect(() => {
		if (!bar) return;
		void overlay.covered;
		untrack(place);
		if (typeof ResizeObserver === 'undefined') return;
		// Another screen, or one more line in the button.
		const sizes = new ResizeObserver(place);
		for (const node of [document.body, bar]) sizes.observe(node);
		return () => sizes.disconnect();
	});
</script>

<svelte:window
	onscroll={() => {
		messages.scrolled();
		place();
	}}
/>

<div class="only-spoken" role="status" aria-live="polite">{spoken}</div>
{#if message}
	{#key message.id}
		<div class={['toast', { over: overlay.covered }]} bind:this={bar} style:translate="0 {-lift}px" in:dim={{ duration: 140 }}>
			{#if message.pins?.length}
				<span class="pins">{#each message.pins.slice(0, 2) as pin (pin.id)}<Thumb {pin} size={40} />{/each}</span>
			{/if}
			<p>
				<bdi {@attach uncut}>{message.text}</bdi>
				{#if message.sub}<bdi class="sub">{message.sub}</bdi>{/if}
			</p>
			{#if message.action}
				<div class="buttons">
					<button
						type="button"
						class="type-label"
						onclick={() => {
							const run = message.action?.run;
							messages.dismiss();
							run?.();
						}}>{message.action.label}</button
					>
					{#if !message.action.offer}<IconButton name="close" label={t('all.closeMessage')} onclick={messages.dismiss} />{/if}
				</div>
			{/if}
		</div>
	{/key}
{/if}

<style>
	.toast {
		position: fixed;
		z-index: var(--layer-message);
		inset-inline: 8px;
		bottom: calc(8px + max(var(--message-floor, var(--bar-height)), var(--safe-bottom)));
		margin-inline: auto;
		max-width: 480px;
		min-height: 48px;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		column-gap: 8px;
		padding-inline: 16px;
		border-radius: 10px;
		background: var(--ink);
		color: var(--ground);
	}
	/* Sideways one line leaves the buttons of a picture free. */
	@media (max-height: 480px) {
		.toast {
			max-width: 40rem;
		}
	}
	/* A sheet covers the bar at the bottom. */
	.over {
		bottom: calc(8px + max(var(--message-floor, 0px), var(--safe-bottom)));
	}
	p {
		flex: 1 1 7rem;
		min-width: 0;
		padding-block: 12px;
		line-height: calc(1.3rem * var(--tall));
	}
	p bdi {
		overflow: hidden;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 4;
		line-clamp: 4;
	}
	p .sub {
		font-size: 0.8125rem;
		-webkit-line-clamp: 3;
		line-clamp: 3;
	}
	.pins {
		display: flex;
		margin-inline-start: -8px;
	}
	.pins > :global(* + *) {
		margin-inline-start: -20px;
		box-shadow: 0 0 0 1px var(--ink);
	}
	.buttons {
		display: flex;
		align-items: center;
		margin-inline: auto -12px;
	}
	.buttons > button:first-child {
		min-height: 48px;
		min-width: 48px;
		padding-inline: 12px;
		text-decoration: underline;
		text-decoration-thickness: 2px;
		text-underline-offset: 4px;
		text-decoration-color: var(--accent);
		border-radius: 10px;
		cursor: pointer;
	}
	.buttons :global(button:active) {
		background: none;
	}
	.buttons :global(button:focus-visible) {
		outline-color: currentColor;
		outline-offset: -4px;
	}
</style>
