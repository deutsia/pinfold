<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import type { Pin } from '../api/types.ts';
	import { library } from '../data/library.svelte.ts';
	import type { Collection, SaveResult } from '../data/model.ts';
	import Button from './Button.svelte';
	import Field from './Field.svelte';
	import { notSaved, removePin } from './pin-actions.ts';
	import Row from './Row.svelte';
	import Sheet from './Sheet.svelte';
	import { toast } from './toast.svelte.ts';

	/** Open while there is a pin. */
	let { pin, onclose }: { pin: Pin | null; onclose: () => void } = $props();

	let naming = $state(false);
	let name = $state('');
	let error = $state<string | null>(null);
	let busy = $state(false);

	// The sheet keeps its content while it slides out.
	let last: Pin | null = null;
	const shown = $derived(pin ? (last = pin) : last);
	const inside = $derived(new Set(shown ? library.inCollections(shown.id).map((c) => c.id) : []));

	$effect(() => {
		if (pin) return;
		naming = false;
		name = '';
		error = null;
	});

	function report(r: SaveResult) {
		if (!r.ok) toast(notSaved(r));
		return r.ok;
	}

	async function toggle(c: Collection) {
		if (!shown || busy) return;
		busy = true;
		if (inside.has(c.id)) report((await library.removeFromCollection(c.id, [shown.id])).result);
		else report(await library.save(shown, c.id));
		busy = false;
	}

	async function create() {
		if (!shown || busy) return;
		const wanted = name.trim();
		if (!wanted) {
			error = t('library.nameMissing');
			return;
		}
		if (library.collections.some((c) => c.name.toLowerCase() === wanted.toLowerCase())) {
			error = t('library.nameTaken');
			return;
		}
		busy = true;
		const { result } = await library.createCollection(wanted.slice(0, 100), [shown]);
		busy = false;
		if (!report(result)) return;
		toast(t('library.savedIn', { name: wanted }));
		onclose();
	}
</script>

<Sheet open={pin !== null} title={t('pin.addTo')} {onclose}>
	{#if shown}
		<div class="list">
			{#each library.collections as c (c.id)}
				<Row title={c.name} sub={t('count.pins', { count: c.pinIds.length })} checked={inside.has(c.id)} onclick={() => toggle(c)} />
			{/each}
		</div>
		{#if naming}
			<div class="new">
				<!-- svelte-ignore a11y_autofocus -->
				<Field label={t('library.name')} bind:value={name} {error} maxlength={100} autocapitalize="sentences" autofocus onsubmit={create} />
				<Button kind="main" wide {busy} onclick={create}>{t('library.createSave')}</Button>
			</div>
		{:else}
			<Row title={t('library.new')} icon="plus" onclick={() => (naming = true)} />
		{/if}
		{#if !naming && library.isSaved(shown.id)}
			<Row
				title={t('pin.remove')}
				sub={inside.size > 0 ? t('pin.removeAlso') : null}
				icon="delete"
				danger
				onclick={async () => {
					if (shown && (await removePin(shown))) onclose();
				}}
			/>
		{/if}
	{/if}
</Sheet>

<style>
	.new {
		display: grid;
		gap: 12px;
		padding-block: 16px;
	}
</style>
