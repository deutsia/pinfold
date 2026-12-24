<script lang="ts">
	import { list, sentences, t } from '../i18n/index.svelte.ts';
	import { page } from '$app/state';
	import { forgetDamaged, readDamaged } from '../data/migrate.ts';
	import { whyAsk } from '../instance.ts';
	import { Device, Router, type BlockReason } from '../native/index.ts';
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
	let reason = $state<BlockReason | null>(null);
	$effect(() => {
		if (blocked) reason = blocked;
	});
	$effect(() => onidle(!askInstance && !askDamaged && !discarding));

	$effect(() => {
		const { status, counts } = app.report ?? {};
		if (status !== 'done' || !counts) return;
		const said = [];
		if (counts.favorites + counts.collections > 0) said.push(t('update.moved'));
		if (counts.history > 0) said.push(t('update.history'));
		if (said.length > 0) toast(sentences(...said));
	});

	function plainName(key: string): string {
		const names: Record<string, string> = {
			'pinfold-favorites': t('old.favorites'),
			'pinfold-collages': t('old.collages'),
			'pinfold-follows': t('old.follows'),
			'pinfold-settings': t('old.settings'),
			'pinfold-search-history': t('old.searches'),
			'pinfold-history': t('old.history')
		};
		return names[key] ?? t('old.other');
	}
	const joined = $derived(list([...new Set(names)]));

	async function goWithout() {
		busy = true;
		try {
			// The sheet has said what this means.
			await Router.setRoute({ config: { mode: 'direct' }, confirmed: true });
			onchosen();
		} catch {
			toast(t('fail.notChanged'));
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
				toast(t('update.savedFile'));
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
			toast(t('fail.notDeleted'));
		}
	}
</script>

<Sheet open={askInstance} title={t('update.askTitle')} onclose={() => (instanceSeen = true)}>
	<p>{sentences(reason ? whyAsk(reason) : '', t('update.askText'))}</p>
	<div class="buttons">
		<Button kind="main" wide {busy} onclick={goWithout}>{t('update.usePinterest')}</Button>
		<Button
			wide
			onclick={() => {
				instanceSeen = true;
				void openScreen('/settings/instance');
			}}>{t('update.pickInstance')}</Button
		>
	</div>
</Sheet>

<Sheet open={askDamaged && !discarding} title={t('update.damagedTitle')} onclose={() => (damagedSeen = true)}>
	<p>{t('update.damagedText', { list: joined })}</p>
	<div class="buttons">
		<Button kind="main" wide {busy} onclick={exportText}>{t('library.saveFile')}</Button>
		<Button kind="danger" wide onclick={() => (discarding = true)}>{t('update.deleteOld')}</Button>
		<Button kind="quiet" wide onclick={() => (damagedSeen = true)}>{t('update.later')}</Button>
	</div>
</Sheet>
<Confirm
	open={discarding}
	title={t('update.deleteTitle')}
	text={t('update.deleteText')}
	action={t('update.deleteOld')}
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
