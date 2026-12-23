<script lang="ts">
	import { page } from '$app/state';
	import { forgetDamaged, readDamaged } from '../data/migrate.ts';
	import { Device } from '../native/index.ts';
	import { Button, Confirm, nativeText, Sheet, toast } from '../ui/index.ts';
	import { app } from './app.svelte.ts';
	import { openScreen } from './moves.svelte.ts';

	/** Things to settle once the app is open: a connection to choose, old data that could not be read. */
	let { onidle }: { onidle: (idle: boolean) => void } = $props();

	const WHY = {
		unset: 'No connection is chosen on this phone.',
		damaged: 'The connection you had chosen could not be read, and Pinfold does not guess.',
		'retired-instance': 'The instance you used before no longer works.'
	};

	const blocked = $derived(app.firstRun ? null : (app.route?.blocked ?? null));
	const names = $derived(app.report?.damaged.map(plainName) ?? []);

	let routeSeen = $state(false);
	let damagedSeen = $state(false);
	let discarding = $state(false);
	let busy = $state(false);

	/** The privacy screens say the same themselves, and are where this leads. */
	const askRoute = $derived(blocked !== null && !routeSeen && !page.url.pathname.startsWith('/settings/privacy'));
	const askDamaged = $derived(!askRoute && names.length > 0 && !damagedSeen);
	let why = $state('');
	$effect(() => {
		if (blocked) why = WHY[blocked];
	});
	$effect(() => onidle(!askRoute && !askDamaged && !discarding));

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

<Sheet open={askRoute} title="Choose a connection" onclose={() => (routeSeen = true)}>
	<p>{why} Nothing is sent until you choose one. What you saved is still here.</p>
	<div class="buttons">
		<Button
			kind="main"
			wide
			onclick={() => {
				routeSeen = true;
				void openScreen('/settings/privacy');
			}}>Choose a connection</Button
		>
		<Button wide onclick={() => (routeSeen = true)}>Later</Button>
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
