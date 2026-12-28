<script module lang="ts">
	/** The picture the list was last opened for. */
	let choosing = $state<string | null>(null);
</script>

<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import { untrack } from 'svelte';
	import type { Pin } from '../api/types.ts';
	import { library } from '../data/library.svelte.ts';
	import type { Collection, SaveResult } from '../data/model.ts';
	import Button from './Button.svelte';
	import CollectionRows from './CollectionRows.svelte';
	import Field from './Field.svelte';
	import { notSaved, savedWhere, unsave } from './pin-actions.ts';
	import Row from './Row.svelte';
	import Sheet from './Sheet.svelte';
	import Thumb from './Thumb.svelte';
	import { toast } from './toast.svelte.ts';
	import { offerUndo } from './undo.ts';

	/** Open while there is a pin. */
	let { pin, onclose }: { pin: Pin | null; onclose: () => void } = $props();

	// The sheet keeps its content while it slides out.
	let last: Pin | null = null;
	const shown = $derived(pin ? (last = pin) : last);
	const saved = $derived(!!shown && library.isSaved(shown.id));
	const collections = $derived(shown ? library.inCollections(shown.id) : []);
	const inside = $derived(new Set(collections.map((c) => c.id)));

	/** Already in a collection: check boxes and Done. Otherwise one tap adds the picture and closes the list. */
	const changing = untrack(() => collections.length > 0);
	let naming = $state(untrack(() => library.collections.length === 0));
	let name = $state('');
	let error = $state<string | null>(null);
	let busy = $state(false);

	// The list does all that the Undo of "Added to" does, so that message goes and leaves its room to the list.
	$effect(() => {
		choosing = pin?.id ?? null;
	});

	async function attempt(change: () => Promise<SaveResult>): Promise<boolean> {
		if (busy) return false;
		busy = true;
		const r = await change();
		busy = false;
		if (!r.ok) toast(notSaved(r));
		return r.ok;
	}

	/** Says where the picture is now. Undo leaves everything alone that was done with it since then. */
	function added(to: string, name: string, { id }: Pin, wasSaved: boolean, isNew = false) {
		const undo = async () => {
			const there = () => library.collections.find((c) => c.id === to);
			let result: SaveResult = { ok: true };
			if (there()) ({ result } = await library.removeFromCollection(to, [id]));
			if (result.ok && isNew && there()?.pinIds.length === 0) ({ result } = await library.deleteCollection(to));
			if (result.ok && !wasSaved && library.inCollections(id).length === 0) ({ result } = await library.remove([id]));
			return result;
		};
		onclose();
		choosing = null;
		offerUndo(`add-${to}`, [id], String, undo, {
			say: ({ length: count }) => ({ text: count === 1 ? t('library.addedTo', { name }) : t('job.added', { count, name }) }),
			still: (one) => one !== choosing && library.inCollections(one).some((c) => c.id === to)
		});
	}

	async function pick(c: Collection) {
		if (!shown) return;
		const { id } = shown;
		if (changing) {
			// Changes wait for each other by themselves, so that no box ignores a tap.
			const r = inside.has(c.id) ? (await library.removeFromCollection(c.id, [id])).result : await library.save(shown, c.id);
			if (!r.ok) toast(notSaved(r));
			return;
		}
		const wasSaved = saved;
		if (await attempt(() => library.save(shown, c.id))) added(c.id, c.name, shown, wasSaved);
	}

	async function create() {
		if (!shown) return;
		const wanted = name.trim();
		if (!wanted) error = t('library.nameMissing');
		else if (library.collections.some((c) => c.name.toLowerCase() === wanted.toLowerCase())) error = t('library.nameTaken');
		else {
			const wasSaved = saved;
			let made = '';
			const done = await attempt(async () => {
				const r = await library.createCollection(wanted.slice(0, 100), [shown]);
				made = r.id;
				return r.result;
			});
			if (!done) return;
			if (changing) naming = false;
			else added(made, wanted, shown, wasSaved, true);
		}
	}

	const title = $derived(naming ? t('library.new') : changing && shown ? savedWhere(shown) : t('pin.addTo'));
	const leaves = $derived(
		collections.length === 0 ? null : collections.length === 1 ? t('pin.unsaveAlso', { name: collections[0].name }) : t('pin.unsaveAlsoMany', { count: collections.length })
	);
</script>

{#snippet footer()}
	<div class="footer">
		<Row
			title={t('pin.unsave')}
			sub={leaves}
			onclick={async () => {
				if (shown && (await unsave([shown]))) onclose();
			}}
		/>
		{#if changing}<Button kind="main" wide onclick={onclose}>{t('all.done')}</Button>{/if}
	</div>
{/snippet}

<Sheet open={pin !== null} {title} {onclose} canClose={naming || !changing} footer={saved && (!naming || library.collections.length === 0) ? footer : undefined}>
	{#snippet lead()}<Thumb pin={shown} size={40} />{/snippet}
	{#if naming}
		<div class="new">
			<!-- svelte-ignore a11y_autofocus -->
			<Field label={t('library.name')} bind:value={name} {error} maxlength={100} autocapitalize="sentences" autofocus onsubmit={create} />
			<Button kind="main" wide {busy} onclick={create}>{t('library.createAdd')}</Button>
		</div>
	{:else if shown}
		<CollectionRows
			inside={changing ? inside : undefined}
			onpick={pick}
			onnew={() => {
				[naming, name, error] = [true, '', null];
			}}
		/>
	{/if}
</Sheet>

<style>
	.new {
		display: grid;
		gap: 12px;
		padding-block: 16px;
	}
	.footer {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: minmax(0, 1fr);
		align-items: center;
		gap: 28px;
	}
</style>
