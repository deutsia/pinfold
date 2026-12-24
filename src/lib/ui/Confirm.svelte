<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import Button from './Button.svelte';
	import Sheet from './Sheet.svelte';

	interface Props {
		open: boolean;
		title: string;
		text: string;
		/** Names what happens: "Delete collection", never "OK". */
		action: string;
		danger?: boolean;
		cancel?: string;
		onconfirm: () => unknown;
		onclose: () => void;
	}
	let { open, title, text, action, danger = false, cancel = t('all.cancel'), onconfirm, onclose }: Props = $props();

	const uid = $props.id();
	let busy = $state(false);

	async function confirm() {
		busy = true;
		try {
			await onconfirm();
		} finally {
			busy = false;
		}
		onclose();
	}
</script>

<Sheet {open} {title} {onclose} role="alertdialog" describedby={uid}>
	<p id={uid}>{text}</p>
	<div class="buttons">
		<Button kind={danger ? 'danger' : 'main'} wide {busy} onclick={confirm}>{action}</Button>
		<Button kind="plain" wide onclick={onclose}>{cancel}</Button>
	</div>
</Sheet>

<style>
	p {
		color: var(--ink-2);
	}
	.buttons {
		display: grid;
		gap: 8px;
		margin-top: 20px;
	}
</style>
