<script lang="ts">
	import { sentences, t } from '$lib/i18n/index.svelte.ts';
	import { onDestroy } from 'svelte';
	import { app } from '$lib/app/index.ts';
	import { followName, follows } from '$lib/data/follows.svelte.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { I2P_INSTANCE, nameOf, netOf, shortAddress, whyAsk } from '$lib/instance.ts';
	import { Button, Confirm, Field, Header, IconButton, notSaved, Row, Sheet, Switch, toast } from '$lib/ui/index.ts';
	import { about, addressProblem, KNOWN_INSTANCES, needs, operatorSees, tidy, wholeAddress, whyNot } from './explain.ts';
	import { instances } from './instances.svelte.ts';

	const { used, own, checking, refused } = $derived(instances);
	/** Nothing loads until the user has chosen. */
	const ask = $derived(app.route?.blocked ?? null);
	const all = $derived([...KNOWN_INSTANCES.map((k) => k.base), ...own]);
	onDestroy(instances.forget);

	/** What the open question is about: an address, or null for Off. The words stay while it closes. */
	let asked = $state<string | null>(null);
	let asking = $state(false);
	/** Off is chosen while no instance is on, so there is nothing to turn off. */
	let without = $state(false);
	function pick(base: string | null) {
		if (base !== null && base === checking) return;
		// Stay with what is in use.
		if (base === used && !ask) return instances.stop();
		asked = base;
		without = !used;
		asking = true;
	}

	let typing = $state(false);
	let typed = $state('');
	/** The address that did not answer and is corrected, or null for one more. */
	let instead = $state<string | null>(null);
	let problem = $state<string | null>(null);
	let input = $state<HTMLInputElement>();
	const whole = $derived(wholeAddress(typed));
	function type(old: string | null) {
		if (old !== null || instead !== null) typed = old ?? '';
		instead = old;
		problem = null;
		typing = true;
	}
	async function useTyped() {
		const base = tidy(whole);
		if (!base) problem = addressProblem(whole);
		else if (instances.full && instead === null && !all.includes(base)) problem = t('instance.full');
		if (!base || problem) return input?.focus();
		const r = await instances.keep(base, instead);
		if (!r.ok) return toast(notSaved(r));
		typing = false;
		typed = '';
		if (base !== used) void instances.use(base);
	}

	const sees = (base: string) => sentences(operatorSees(base), needs(netOf(base)) ?? '');
	/** Only the people and boards. Topics are searched for by their name, and an instance can do that. */
	const paused = $derived(follows.list.filter((f) => f.kind !== 'topic'));
	/** What someone who has no instance on loses. */
	const costs = $derived([
		t('instance.costBoards'),
		t('instance.costLinks'),
		t('instance.costRelated'),
		...(paused.length === 1 ? [t('instance.costFollow', { name: followName(paused[0]) })] : []),
		...(paused.length > 1 ? [t('instance.costFollows', { count: paused.length })] : []),
		...(settings.current.hideAi ? [t('instance.costAi')] : []),
		...(settings.current.hideShopping ? [t('instance.costProducts')] : [])
	]);

	const failed = (base: string) => refused?.base === base;
	/** What happens to an address can be read without looking for it. */
	const inSight = (base: string) => (node: HTMLElement) => {
		if (base === checking || failed(base)) node.scrollIntoView({ block: 'nearest' });
	};
	const removable = (base: string) => own.includes(base) && base !== used;
	function sub(base: string): string | null {
		if (base === checking) return t(netOf(base) === 'web' ? 'instance.checking' : 'instance.checkingLong');
		return base === refused?.base ? sentences(whyNot(base, refused.code), used ? t('instance.still', { name: nameOf(used) }) : ask ? '' : t('instance.isOff')) : about(base);
	}
</script>

{#snippet whatChanges()}
	{#if !used}
		<p class="until">{t('instance.until')}</p>
		<ul>
			{#each costs as cost (cost)}<li>{cost}</li>{/each}
		</ul>
	{/if}
{/snippet}

<svelte:head><title>{t('place.instance')}</title></svelte:head>

<Header title={t('place.instance')} back sticky />
<main data-screen="settings-instance" class="set">
	{#if !app.route}
		<p class="lead">{t('instance.failed')}</p>
	{:else}
		{#if ask}
			<p class="lead">{sentences(whyAsk(ask), t('instance.ask'))}</p>
			<div class="without"><Button wide onclick={() => pick(null)}>{t('instance.withoutAction')}</Button></div>
		{:else}
			<!-- Already on while the first one is checked, so that it can be seen to do something and turned off again. -->
			<Switch
				label={t('instance.use')}
				sub={used ? t('instance.isOn', { name: nameOf(used) }) : checking ? sub(checking) : t('instance.isOff')}
				checked={!!used || !!checking}
				onchange={(on) => (on ? pick(instances.last) : used ? pick(null) : instances.stop())}
			/>
			<p class="lead about">{used ? t('instance.text') : sentences(t('instance.notNeeded'), t('instance.text'))}</p>
		{/if}

		<h2>{t('instance.list')}</h2>
		<p class="who type-small">{t('instance.who')}</p>
		<div class="list" aria-live="polite">
			{#each all as base (base)}
				<div class={['one', { used: base === used }]} {@attach inSight(base)}>
					<Row title={nameOf(base)} sub={sub(base)} problem={failed(base)} checked={base === used} onclick={() => pick(base)}>
						{#snippet end()}
							{#if base === checking}
								<Button kind="quiet" onclick={instances.stop}>{t('all.stop')}</Button>
							{:else if removable(base)}
								<span class="remove"><IconButton name="close" size={18} label={t('home.remove', { name: shortAddress(base) })} onclick={() => instances.remove(base)} /></span>
							{/if}
						{/snippet}
					</Row>
					{#if base === checking}<span class="pf-wait"></span>{/if}
					{#if failed(base)}
						<div class="again">
							<Button kind="quiet" onclick={() => instances.use(base)}>{t('all.tryAgain')}</Button>
							{#if removable(base)}<Button kind="quiet" onclick={() => type(base)}>{t('instance.change')}</Button>{/if}
						</div>
					{/if}
				</div>
			{/each}
		</div>
		<Row title={t('instance.another')} icon="plus" onclick={() => type(null)} />
	{/if}
</main>

<Confirm
	open={asking}
	title={asked === null ? t(without ? 'instance.withoutTitle' : 'instance.offTitle') : asked === I2P_INSTANCE ? t('instance.useI2pTitle') : t('instance.useTitle', { name: shortAddress(asked) })}
	text={asked === null ? t('instance.offText') : sees(asked)}
	action={t(asked !== null ? 'instance.useAction' : without ? 'instance.withoutAction' : 'all.turnOff')}
	onconfirm={() => void (asked === null ? instances.turnOff() : instances.use(asked))}
	onclose={() => (asking = false)}
>
	{#if asked !== null}{@render whatChanges()}{/if}
</Confirm>

<Sheet open={typing} title={t(instead === null ? 'instance.another' : 'instance.change')} onclose={() => (typing = false)}>
	<Field
		label={t('instance.address')}
		dir="ltr"
		type="url"
		bind:value={typed}
		bind:input
		maxlength={400}
		error={problem}
		data-autofocus
		oninput={() => (problem = null)}
		onsubmit={useTyped}
	/>
	<p class="sees">{sees(whole)}</p>
	{@render whatChanges()}
	<div class="use"><Button kind="main" wide onclick={useTyped}>{t('instance.useThis')}</Button></div>
</Sheet>

<style>
	.until {
		font-weight: 650;
	}
	.about,
	.without {
		margin-top: 8px;
	}
	/* A bar from edge to edge, so that the one in use is seen at a glance. */
	.used :global(.main),
	.used :global(.main:active) {
		background: var(--accent);
	}
	.used :global(:is(.main, .sub, .tick)) {
		color: var(--on-accent);
	}
	.who,
	.sees,
	li {
		color: var(--ink-2);
	}
	.who {
		padding-bottom: 8px;
	}
	main :global([aria-pressed='true'] .title) {
		font-weight: 650;
	}
	/* Not below the title, which stays at the top. */
	.one {
		scroll-margin-block: 9rem calc(var(--safe-bottom) + 16px);
	}
	.remove {
		margin-inline-end: -12px;
	}
	.again {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		/* The words are in line with the row above. */
		margin-inline-start: -8px;
	}
	.until,
	.sees {
		margin-top: 12px;
	}
	ul {
		padding-inline-start: 1.25em;
		list-style: disc;
	}
	li {
		padding-block: 2px;
	}
	.use {
		margin-top: 20px;
	}
</style>
