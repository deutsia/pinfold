<script lang="ts">
	import { clearsOnStart, MB } from '$lib/app/native-settings.ts';
	import { follows } from '$lib/data/follows.svelte.ts';
	import { hidden } from '$lib/data/hidden.svelte.ts';
	import { readDamaged } from '$lib/data/migrate.ts';
	import type { Settings } from '$lib/data/model.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { Router } from '$lib/native/index.ts';
	import { Button, Confirm, Header, Row, Sheet, Switch, toast } from '$lib/ui/index.ts';
	import Accents from './Accents.svelte';
	import { change, changeCache, count } from './change.ts';
	import Choice from './Choice.svelte';
	import { saveBackup, saveDamaged } from './files.ts';
	import { stateName } from './privacy/explain.ts';
	import { watchRoute } from './route.svelte.ts';

	const route = watchRoute();
	const s = $derived(settings.current);

	const HISTORY: Record<Settings['history'], string> = { off: 'history off', session: 'history until closed', keep: 'history on' };
	const privacy = $derived(
		route.state?.config ? `${stateName(route.state)}. ${HISTORY[s.history].replace(/^h/, 'H')}` : route.state ? stateName(route.state) : null
	);

	const THEMES = [
		{ value: 'system', label: 'System' },
		{ value: 'light', label: 'Light' },
		{ value: 'dark', label: 'Dark' },
		{ value: 'black', label: 'Black' }
	] as const;
	const SIZES = [
		{ value: 'small', label: 'Small' },
		{ value: 'normal', label: 'Normal' },
		{ value: 'large', label: 'Large' }
	] as const;
	const LIMITS_MB = [100, 250, 500, 1000, 0];

	let open = $state<'reset' | 'storage' | null>(null);
	const close = () => (open = null);

	// Loaded pictures
	let bytes = $state<number | null>(null);
	let emptying = $state(false);
	const measure = () => Router.cacheInfo().then((i) => (bytes = i.bytes), () => (bytes = null));
	$effect(() => void measure());
	const used = $derived(bytes === null ? null : bytes === 0 ? 'None yet' : bytes < MB ? 'Less than 1 MB' : `${Math.round(bytes / MB)} MB`);
	const limits = $derived(
		[...new Set([...LIMITS_MB, s.cacheMb])]
			.sort((a, b) => (a || Infinity) - (b || Infinity))
			.map((mb) => ({ value: String(mb), label: mb === 0 ? 'Keep none' : mb >= 1000 && mb % 1000 === 0 ? `${mb / 1000} GB` : `${mb} MB` }))
	);

	async function setLimit(value: string) {
		if (await changeCache({ cacheMb: Number(value) })) await measure();
	}
	async function empty() {
		emptying = true;
		try {
			await Router.clearCache();
			toast('Loaded pictures deleted');
		} catch {
			toast('Not deleted. Try again.');
		}
		await measure();
		emptying = false;
	}

	// Files
	let picking = $state(false);

	/** One system dialog at a time. */
	async function pick(run: () => Promise<unknown>) {
		if (picking) return;
		picking = true;
		await run();
		picking = false;
	}

	let damaged = $state.raw<{ key: string; text: string }[]>([]);
	$effect(() => {
		readDamaged().then((d) => (damaged = d), () => {});
	});
</script>

<svelte:head><title>Settings</title></svelte:head>

<Header title="Settings" back sticky />
<main data-screen="settings" class="set">
	<Row title="Privacy" sub={privacy} icon="lock" href="/settings/privacy" />

	<h2>Appearance</h2>
	<Choice label="Theme" options={THEMES} value={s.theme} onchange={(theme) => change({ theme })} />
	<Accents value={s.accent} onchange={(accent) => change({ accent })} />
	<Choice label="Pictures in lists" options={SIZES} value={s.tileSize} onchange={(tileSize) => change({ tileSize })} />
	<Switch label="Less motion" sub="Nothing slides or grows" checked={s.reduceMotion} onchange={(reduceMotion) => change({ reduceMotion })} />
	<div class="quiet"><Button kind="quiet" onclick={() => (open = 'reset')}>Reset appearance</Button></div>

	<h2>What you see</h2>
	<Row title="Following" sub={follows.list.length > 0 ? count(follows.list.length, 'topic, board or person', 'topics, boards and people') : 'Nothing yet'} href="/settings/following" />
	<Row
		title="Hidden"
		sub={hidden.people.length + hidden.pins.length > 0
			? `${count(hidden.people.length, 'person', 'people')}, ${count(hidden.pins.length, 'pin')}`
			: 'Nobody and nothing'}
		href="/settings/hidden"
	/>
	<Switch
		label="Hide AI pictures"
		sub="Only those that Pinterest marks as made or changed with AI"
		checked={s.hideAi}
		onchange={(hideAi) => change({ hideAi })}
	/>
	<Switch
		label="Hide products"
		sub="Only those that Pinterest marks as for sale"
		checked={s.hideShopping}
		onchange={(hideShopping) => change({ hideShopping })}
	/>

	<h2>Playback and data</h2>
	<Switch label="Repeat short videos" sub="Those under 30 seconds" checked={s.loopShort} onchange={(loopShort) => change({ loopShort })} />
	<Switch label="Use less data" sub="Smaller pictures, less sharp" checked={s.lessData} onchange={(lessData) => change({ lessData })} />
	<Row
		title="Loaded pictures"
		sub={s.cacheMb === 0 ? 'None are kept' : [used, `limit ${limits.find((l) => l.value === String(s.cacheMb))?.label}`].filter(Boolean).join(', ')}
		arrow
		onclick={() => (open = 'storage')}
	/>

	<h2>Your data</h2>
	<Row title="Save a backup" sub="Library, follows, hidden, looks. The file is not encrypted" onclick={() => pick(saveBackup)} />
	<Row title="Open a backup" sub="Shows what is in it before anything is added" href="/import" />
	{#if damaged.length > 0}
		<Row
			title="Old data that could not be read"
			sub="From an earlier version. Save it as a text file"
			onclick={() => pick(() => saveDamaged(damaged))}
		/>
	{/if}

	<h2>Pinfold</h2>
	<Row title="About" sub="Version, source and licenses" href="/settings/about" />
	<Row title="Donate" href="/settings/donate" />
</main>

<Confirm
	open={open === 'reset'}
	title="Reset appearance?"
	text="Theme, color, picture size and motion go back to how they were at first. Nothing else changes."
	action="Reset appearance"
	onconfirm={async () => {
		const r = await settings.resetAppearance();
		toast(r.ok ? 'Appearance reset' : 'Not changed. The phone could not store it.');
	}}
	onclose={close}
/>

<Sheet open={open === 'storage'} title="Loaded pictures" onclose={close}>
	<p class="explain">
		Pictures you have seen are kept on this phone, so they need not be loaded again.
		{#if s.cacheMb === 0}
			Right now none are kept.
		{:else if clearsOnStart(s)}
			They are deleted each time Pinfold starts.
		{:else}
			They stay when Pinfold is closed. The oldest go first when the limit is reached.
		{/if}
	</p>
	<Choice label="Limit" options={limits} value={String(s.cacheMb)} onchange={setLimit} />
	<div class="buttons"><Button wide busy={emptying} disabled={bytes === 0} onclick={empty}>{used && bytes !== 0 ? `Delete ${used === 'Less than 1 MB' ? 'them' : used} now` : 'Nothing to delete'}</Button></div>
</Sheet>

<style>
	.quiet {
		margin: 4px -8px 0;
	}
	.explain {
		color: var(--ink-2);
	}
	.buttons {
		margin-top: 20px;
	}
</style>
