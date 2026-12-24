<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import { Button, Field, Sheet } from '$lib/ui/index.ts';
	import { nameProblem } from './local.ts';

	interface Props {
		open: boolean;
		title: string;
		action: string;
		/** The name to start with. */
		name?: string;
		/** Id of the collection that has this name now. */
		own?: string;
		/** True closes the sheet. */
		onsave: (name: string) => Promise<boolean>;
		onclose: () => void;
	}
	let { open, title, action, name = '', own, onsave, onclose }: Props = $props();

	let value = $state('');
	let error = $state<string | null>(null);
	let busy = $state(false);

	$effect.pre(() => {
		if (!open) return;
		value = name;
		error = null;
	});

	async function save() {
		if (busy) return;
		error = nameProblem(value, own);
		if (error) return;
		busy = true;
		const ok = await onsave(value.trim());
		busy = false;
		if (ok) onclose();
	}
</script>

<Sheet {open} {title} {onclose}>
	<div class="form">
		<Field
			label={t('library.name')}
			bind:value
			{error}
			maxlength={100}
			autocapitalize="sentences"
			data-autofocus
			oninput={() => (error = null)}
			onsubmit={save}
		/>
		<Button kind="main" wide {busy} onclick={save}>{action}</Button>
	</div>
</Sheet>

<style>
	.form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 16px;
	}
</style>
