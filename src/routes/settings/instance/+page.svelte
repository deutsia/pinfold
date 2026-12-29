<script lang="ts">
	import { sentences, t } from '$lib/i18n/index.svelte.ts';
	import { onDestroy, untrack } from 'svelte';
	import { app } from '$lib/app/index.ts';
	import { followName, follows } from '$lib/data/follows.svelte.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { health } from '$lib/instance-health.svelte.ts';
	import { I2P_INSTANCE, nameOf, netOf, shortAddress, whyAsk } from '$lib/instance.ts';
	import { Button, Confirm, Field, Header, IconButton, notSaved, Row, Sheet, Switch, toast } from '$lib/ui/index.ts';
	import { about, addressProblem, KNOWN_INSTANCES, needs, operatorSees, tidy, wholeAddress, whyNot } from './explain.ts';
	import { instances } from './instances.svelte.ts';

	const { used, own, checking, refused } = $derived(instances);
	/** Nothing loads until the user has chosen. */
	const ask = $derived(app.route?.blocked ?? null);
	/** The one in use is right under the switch, or the one the switch turns on. That is decided once: later the list would jump under a finger. */
	const first = untrack(() => instances.used ?? instances.last);
	const all = $derived([...KNOWN_INSTANCES.map((k) => k.base), ...own].sort((a, b) => Number(b === first) - Number(a === first)));
	const down = $derived(!!used && health.answers === false);
	/** The words of the switch change their length, and the list must stay where it is. */
	let tallest = $state(0);
	onDestroy(instances.forget);

	/** What the open question is about: an address, or null for Off. The words stay while it closes. */
	let asked = $state<string | null>(null);
	let asking = $state(false);
	/** Off is chosen while no instance is on, so there is nothing to turn off. */
	let without = $state(false);
	function pick(base: string | null) {
		if (base !== null && base === checking) return;
		// Stay with what is in use. When nothing else is being checked, check that one again.
		if (base !== null && base === used && !ask) return checking ? instances.stop() : void instances.use(base);
		// Not asked for now, only the reason is said.
		if (base !== null && instances.rests(base)) return void instances.use(base);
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

	/** What the first one gains comes first. With an instance on, Pinterest does not see the address anyway. */
	const sees = (base: string, named = false) =>
		sentences(
			used ? '' : t('instance.gain'),
			named && !used && netOf(base) === 'web' ? t('instance.seesInstead', { name: shortAddress(base) }) : operatorSees(base),
			needs(netOf(base)) ?? ''
		);
	/** Only the people and boards. Topics are searched for by their name, and an instance can do that. */
	const paused = $derived(follows.list.filter((f) => f.kind !== 'topic'));
	/** What someone who has no instance on loses. */
	const costs = $derived([
		t('instance.costPlaces'),
		...(paused.length === 1 ? [t('instance.costFollow', { name: followName(paused[0]) })] : []),
		...(paused.length > 1 ? [t('instance.costPaused', { count: paused.length })] : []),
		...(settings.current.hideAi && settings.current.hideShopping ? [t('instance.costBoth')]
			: settings.current.hideAi ? [t('instance.costAi')]
			: settings.current.hideShopping ? [t('instance.costProducts')] : [])
	]);

	const failed = (base: string) => refused?.base === base;
	/** What happens to an address can be read without looking for it. */
	const inSight = (base: string) => (node: HTMLElement) => {
		if (base === checking || failed(base)) node.scrollIntoView({ block: 'nearest' });
	};
	/** The one that was on keeps its height without the bar and its words, so that what is below stays where it is. */
	const hold = (node: HTMLElement) => {
		let height = 0;
		const watch = new ResizeObserver(() => (height = node.offsetHeight));
		watch.observe(node);
		node.style.minHeight = '';
		return () => {
			watch.disconnect();
			node.style.minHeight = `${height}px`;
		};
	};
	const removable = (base: string) => own.includes(base) && base !== used;
	/** What the last search and the last pictures said, or the check by hand. Opening the page asks nothing. */
	function now(base: string): string | null {
		if (health.tooMany) return t('instance.tooMany');
		const code = refused?.base === base ? refused.code : null;
		// These say when to try again.
		if (code === 'TIMEOUT' || code === 'IO') return whyNot(base, code);
		// It was a Binternet instance before, so there is no need to wonder what it is.
		if (code && !['BAD_CONTENT', 'SERVER_ERROR', 'TOO_MANY'].includes(code)) return sentences(whyNot(base, code), t('instance.tapAgain'));
		if (health.answers === false) return sentences(t(health.searchError ? 'instance.notAnswering' : 'instance.noPictures'), t('instance.tapAgain'));
		if (health.late) return t('instance.slowPictures');
		if (health.answers === null) return about(base);
		// As long as what stands there while another one is on.
		return t(netOf(base) === 'web' ? 'instance.working' : 'instance.workingHidden');
	}
	/** Right under the switch, which says it already. */
	const saidAbove = (base: string) => base === checking && base === first && !used && !ask;
	function sub(base: string): string | null {
		if (base === checking) return t(netOf(base) === 'web' ? 'instance.checking' : 'instance.checkingLong');
		if (base === used) return now(base);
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
			<div style:min-height="{tallest}px">
				<div bind:clientHeight={null, (height) => (tallest = Math.max(tallest, height ?? 0))}>
					<Switch
						label={t('instance.use')}
						sub={used ? (down ? t('instance.isDown', { name: nameOf(used) }) : t('instance.isWorking')) : checking ? sub(checking) : t('instance.isOff')}
						checked={!!used || !!checking}
						onchange={(on) => (on ? pick(instances.last) : used ? pick(null) : instances.stop())}
					/>
				</div>
			</div>
		{/if}

		<div class="list" role="group" aria-label={t('instance.list')} aria-live="polite">
			{#each all as base (base)}
				<div class={['one', { used: base === used, checking: base === checking }]} {@attach inSight(base)} {@attach base === used && hold}>
					<Row title={nameOf(base)} sub={saidAbove(base) ? null : sub(base)} problem={failed(base) && base !== used} checked={base === used} onclick={() => pick(base)}>
						{#snippet end()}
							{#if base === checking}
								<Button kind="quiet" onclick={instances.stop}>{t('all.stop')}</Button>
							{:else if removable(base)}
								<span class="remove"><IconButton name="close" size={18} label={t('home.remove', { name: shortAddress(base) })} onclick={() => instances.remove(base)} /></span>
							{/if}
						{/snippet}
					</Row>
					{#if base === checking}<span class="pf-wait"></span>{/if}
					{#if saidAbove(base)}<p class="only-spoken">{sub(base)}</p>{/if}
					{#if failed(base) && base !== used}
						<div class="again">
							<Button kind="quiet" disabled={instances.rests(base)} onclick={() => instances.use(base)}>{t('all.tryAgain')}</Button>
							{#if removable(base)}<Button kind="quiet" onclick={() => type(base)}>{t('instance.change')}</Button>{/if}
						</div>
					{/if}
				</div>
			{/each}
		</div>
		<Row title={t('instance.another')} icon="plus" onclick={() => type(null)} />
		<p class="lead about">{sentences(used ? '' : t('instance.notNeeded'), t('instance.text'), t('instance.who'))}</p>
	{/if}
</main>

<Confirm
	open={asking}
	title={asked === null ? t(without ? 'instance.withoutTitle' : 'instance.offTitle') : asked === I2P_INSTANCE ? t('instance.useI2pTitle') : t('instance.useTitle', { name: shortAddress(asked) })}
	text={asked === null ? t('instance.offText') : sees(asked, asked !== I2P_INSTANCE)}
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
	.about {
		margin-top: 24px;
	}
	.without {
		margin-block: 8px;
	}
	/* One line below the name more or less changes nothing. */
	.list :global(.row) {
		min-height: 64px;
	}
	/* A bar from edge to edge, so that the one in use is seen at a glance. */
	.used {
		margin-inline: -16px;
		padding-inline: 16px;
		background: var(--accent);
	}
	.used :global(.main),
	.used :global(.main:active) {
		background: var(--accent);
	}
	.used :global(:is(.main, .sub, .tick, .quiet)) {
		color: var(--on-accent);
	}
	/* With large text Stop goes below the name instead of making it smaller. */
	.checking :global(.row) {
		flex-wrap: wrap;
	}
	.checking :global(.main) {
		flex-basis: 11rem;
	}
	.checking :global(.quiet) {
		margin-inline-start: auto;
	}
	.sees,
	li {
		color: var(--ink-2);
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
