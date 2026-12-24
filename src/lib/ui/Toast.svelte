<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import { dim } from './motion.ts';
	import { messages } from './toast.svelte.ts';

	const message = $derived(messages.current);
	let spoken = $state('');

	// A live region only speaks what changes after it is in the page.
	$effect(() => {
		const action = message?.action?.label;
		const text = action ? t('all.withAction', { message: message.text, action }) : (message?.text ?? '');
		const wait = setTimeout(() => (spoken = text), 60);
		return () => clearTimeout(wait);
	});
</script>

<div class="only-spoken" role="status" aria-live="polite">{spoken}</div>
{#if message}
	{#key message.id}
		<div class="toast" in:dim={{ duration: 140 }}>
			<p><bdi>{message.text}</bdi></p>
			{#if message.action}
				<button
					type="button"
					class="type-label"
					onclick={() => {
						const run = message.action?.run;
						messages.dismiss();
						run?.();
					}}>{message.action.label}</button
				>
			{/if}
		</div>
	{/key}
{/if}

<style>
	.toast {
		position: fixed;
		z-index: var(--layer-message);
		inset-inline: 8px;
		bottom: calc(8px + max(var(--bar-height), var(--safe-bottom)));
		margin-inline: auto;
		max-width: 480px;
		min-height: 48px;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		column-gap: 8px;
		padding-inline: 16px 4px;
		border-radius: 10px;
		background: var(--ink);
		color: var(--ground);
	}
	p {
		flex: 1 1 7rem;
		padding-block: 12px;
	}
	button {
		min-height: 48px;
		min-width: 48px;
		padding-inline: 12px;
		margin-inline-start: auto;
		text-decoration: underline;
		text-decoration-thickness: 2px;
		text-underline-offset: 4px;
		text-decoration-color: var(--accent);
		border-radius: 10px;
		cursor: pointer;
	}
	button:focus-visible {
		outline-color: currentColor;
		outline-offset: -4px;
	}
</style>
