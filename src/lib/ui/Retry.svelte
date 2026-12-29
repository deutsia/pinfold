<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';

	let { onclick, text }: { onclick: () => void; /** For another action. */ text?: string } = $props();
</script>

<button type="button" {onclick} aria-label={text ?? t('pin.retryLabel')}><span class="type-tiny">{text ?? t('pin.retry')}</span></button>

<style>
	button {
		position: absolute;
		inset: 0;
		margin: auto;
		width: max-content;
		max-width: 100%;
		min-width: 48px;
		height: max-content;
		min-height: 48px;
		display: grid;
		place-items: center;
		padding: 4px;
		cursor: pointer;
	}
	span {
		padding: 6px 10px;
		border-radius: 6px;
		background: var(--raised);
		color: var(--ink);
	}
	button:active span {
		background: var(--sunk);
	}
</style>
