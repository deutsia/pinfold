<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import Icon from './Icon.svelte';
	import IconButton from './IconButton.svelte';

	interface Props extends Omit<HTMLInputAttributes, 'value' | 'type' | 'onsubmit'> {
		label: string;
		value?: string;
		type?: 'text' | 'search' | 'url';
		/** Shown under the field. The typed text stays. */
		error?: string | null;
		hint?: string;
		/** The label is only for screen readers, as in the search field. */
		quietLabel?: boolean;
		onsubmit?: (value: string) => void;
		onclear?: () => void;
		input?: HTMLInputElement;
	}
	let {
		label,
		value = $bindable(''),
		type = 'text',
		error = null,
		hint,
		quietLabel = type === 'search',
		onsubmit,
		onclear,
		input = $bindable(),
		...rest
	}: Props = $props();

	const uid = $props.id();
	const described = $derived([error && `${uid}-error`, hint && `${uid}-hint`].filter(Boolean).join(' ') || undefined);
</script>

<div class="field">
	<label for={uid} class={quietLabel ? 'only-spoken' : 'type-small label'}>{label}</label>
	<div class={['box', { wrong: error }]}>
		{#if type === 'search'}<span class="lead"><Icon name="search" /></span>{/if}
		<!-- The attributes ask the keyboard not to learn or send what is typed. -->
		<input
			autocomplete="off"
			autocapitalize="off"
			spellcheck="false"
			{...{ autocorrect: 'off' }}
			enterkeyhint={type === 'search' ? 'search' : 'done'}
			inputmode={type === 'text' ? undefined : type}
			{...rest}
			id={uid}
			type="text"
			role={type === 'search' ? (rest.role ?? 'searchbox') : rest.role}
			class="type-body"
			dir={rest.dir ?? (value === '' ? undefined : 'auto')}
			bind:this={input}
			bind:value
			aria-invalid={error ? 'true' : undefined}
			aria-describedby={described}
			onkeydown={(e) => {
				rest.onkeydown?.(e);
				// Phone keyboards keep the last word "in composition", also while their search key is pressed, so
				// isComposing says nothing here. 229 is an Enter that only picks a word in the keyboard.
				if (e.key === 'Enter' && e.keyCode !== 229 && !e.defaultPrevented && onsubmit) {
					e.preventDefault();
					onsubmit(value);
				}
			}}
		/>
		{#if value !== '' && type === 'search'}
			<IconButton
				name="close"
				size={20}
				label={t('search.clearField')}
				onclick={() => {
					value = '';
					input?.focus();
					onclear?.();
				}}
			/>
		{/if}
	</div>
	{#if error}<p id="{uid}-error" class="type-small error" role="alert">{error}</p>{/if}
	{#if hint}<p id="{uid}-hint" class="type-small hint">{hint}</p>{/if}
</div>

<style>
	.label {
		display: block;
		margin-bottom: 4px;
		color: var(--ink-2);
	}
	.box {
		display: flex;
		align-items: center;
		min-height: 56px;
		padding-inline-end: 4px;
		border: 1.5px solid var(--edge);
		border-radius: 10px;
		background: var(--raised);
	}
	.box:focus-within {
		border-color: var(--accent);
	}
	/* The clear button has its own ring. */
	.box:has(input:focus-visible) {
		box-shadow: 0 0 0 1px var(--accent);
	}
	.wrong {
		border-color: var(--danger);
	}
	.lead {
		padding-inline-start: 14px;
		margin-inline-end: -4px;
	}
	input {
		flex: 1;
		min-width: 0;
		min-height: 52px;
		padding-inline: 14px;
		background: none;
		color: var(--ink);
		caret-color: var(--accent);
		outline: none;
	}
	input::placeholder {
		color: var(--ink-2);
		opacity: 1;
	}
	p {
		margin-top: 6px;
	}
	.hint {
		color: var(--ink-2);
	}
	.error {
		color: var(--danger);
	}
</style>
