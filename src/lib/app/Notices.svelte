<script lang="ts">
	import { page } from '$app/state';
	import { forgetDamaged, readDamaged } from '../data/migrate.ts';
	import { WHY_ASK } from '../instance.ts';
	import { Device, Router } from '../native/index.ts';
	import { Button, Confirm, nativeText, Sheet, toast } from '../ui/index.ts';
	import { app } from './app.svelte.ts';
	import { openScreen } from './moves.svelte.ts';

	/** Things to settle once the app is open: an instance that can no longer be used, old data that could not be read. */
	let { onidle, onchosen }: { onidle: (idle: boolean) => void; onchosen: () => void } = $props();

	const blocked = $derived(app.firstRun ? null : (app.route?.blocked ?? null));
	const names = $derived(app.report?.damaged.map(plainName) ?? []);

	let instanceSeen = $state(false);
	let damagedSeen = $state(false);
	let discarding = $state(false);
	let busy = $state(false);

	/** The screen this leads to says the same itself. */
	const askInstance = $derived(blocked !== null && !instanceSeen && page.url.pathname !== '/settings/instance');
	const askDamaged = $derived(!askInstance && names.length > 0 && !damagedSeen);
	let why = $state('');
	$effect(() => {
		if (blocked) why = WHY_ASK[blocked];
	});
	$effect(() => onidle(!askInstance && !askDamaged && !discarding));

	$effect(() => {
		const { status, counts } = app.report ?? {};
		if (status !== 'done' || !counts) return;
		const moved = counts.favorites + counts.collections > 0;
		const kept = counts.history > 0 ? ' Your viewing history stays on. You can turn it off under Privacy.' : '';
		if (moved || kept) toast(`${moved ? 'Favorites and collages are now together in Library.' : ''}${kept}`.trim());
	});

	function plainName(key: string): string {
		const names: Record<string, string> = {
			'pinfold-favorites': 'favorites',
			'pinfold-collages': 'collages',
			'pinfold-follows': 'followed topics and people',
			'pinfold-settings': 'settings',
			'pinfold-search-history': 'recent searches',
			'pinfold-history': 'viewing history'
		};
		return names[key] ?? 'other data';
	}
	const joined = $derived(new Intl.ListFormat('en', { type: 'conjunction' }).format([...new Set(names)]));

	async function goWithout() {
		busy = true;
		try {
			// The sheet has said what this means.
			await Router.setRoute({ config: { mode: 'direct' }, confirmed: true });
			onchosen();
		} catch {
			toast('Not changed. The phone could not store it.');
		} finally {
			busy = false;
		}
	}
	async function exportText() {
		busy = true;
		try {
			const parts = await readDamaged();
			const text = JSON.stringify(Object.fromEntries(parts.map((p) => [p.key, p.text])), null, '\t');
			const { saved } = await Device.exportFile({ name: 'pinfold-old-data.json', mime: 'application/json', text });
			if (saved) {
				damagedSeen = true;
				await forgetDamaged();
				toast('Saved as a file. The copy inside Pinfold is deleted.');
			}
		} catch (e) {
			toast(nativeText(e));
		} finally {
			busy = false;
		}
	}
	async function discard() {
		try {
			await forgetDamaged();
			damagedSeen = true;
		} catch {
			toast('Not deleted. The phone could not store the change.');
		}
	}
</script>

<Sheet open={askInstance} title="Pinterest or an instance?" onclose={() => (instanceSeen = true)}>
	<p>{why} You can use Pinterest itself, which then sees your internet address, or pick another instance.</p>
	<div class="buttons">
		<Button kind="main" wide {busy} onclick={goWithout}>Use Pinterest</Button>
		<Button
			wide
			onclick={() => {
				instanceSeen = true;
				void openScreen('/settings/instance');
			}}>Pick another instance</Button
		>
	</div>
</Sheet>

<Sheet open={askDamaged && !discarding} title="Some old data could not be read" onclose={() => (damagedSeen = true)}>
	<p>
		Parts of this were damaged: {joined}. Everything that could be read is in your library. You can keep the original text as
		a file.
	</p>
	<div class="buttons">
		<Button kind="main" wide {busy} onclick={exportText}>Save as a file</Button>
		<Button kind="danger" wide onclick={() => (discarding = true)}>Delete the damaged text</Button>
		<Button kind="quiet" wide onclick={() => (damagedSeen = true)}>Ask me next time</Button>
	</div>
</Sheet>
<Confirm
	open={discarding}
	title="Delete the damaged text?"
	text="Nobody can read or repair it after that. The rest of your library stays."
	action="Delete the damaged text"
	danger
	onconfirm={discard}
	onclose={() => (discarding = false)}
/>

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
