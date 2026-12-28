<script lang="ts">
	import { sentences, t } from '$lib/i18n/index.svelte.ts';
	import { tick } from 'svelte';
	import { MAX_INSTANCES, settings } from '$lib/data/settings.svelte.ts';
	import { hostOf, instanceOf, netOf, shortHost, whyAsk } from '$lib/instance.ts';
	import { codeOf, Router, type ImageForm, type RouteConfig, type RouterCode } from '$lib/native/index.ts';
	import { Button, Confirm, Field, Header, IconButton, notSaved, Row, Switch, toast } from '$lib/ui/index.ts';
	import { questions } from '../question.svelte.ts';
	import { watchRoute } from '../route.svelte.ts';
	import { addressProblem, KNOWN_INSTANCES, needs, operatorSees, tidy, wholeAddress, whyNot } from './explain.ts';

	const route = watchRoute();
	const now = $derived(route.state);
	const used = $derived(instanceOf(now?.config));
	/** Nothing loads until the user has chosen. */
	const ask = $derived(now?.blocked ?? null);

	// Only the instance in use has a check. A tap on another one switches to it, once it has answered.
	/** What the switch turns on: the one tapped or used last. */
	let picked = $state(settings.current.instance || KNOWN_INSTANCES[0].base);
	let typed = $state('');
	let filled = false;
	$effect(() => {
		if (!now || filled) return;
		filled = true;
		if (used) picked = used;
	});
	const base = $derived(wholeAddress(typed) || picked);
	/** What the text under the field is about. */
	const about = $derived(wholeAddress(typed) || used || picked);
	const known = $derived(KNOWN_INSTANCES.some((k) => k.base === about));

	/** The user's own: added, or used before. Older versions kept only the last one. */
	const own = $derived(
		[...new Set([...settings.current.instances, settings.current.instance, used ?? ''])]
			.filter((b) => b !== '' && !KNOWN_INSTANCES.some((k) => k.base === b))
	);
	const remember = (base: string) => settings.set({ instances: [...new Set([base, ...own])].slice(0, MAX_INSTANCES) });
	/** Only kept, not asked: the user may want several, and one that is down today can be back tomorrow. */
	async function add() {
		edited();
		const wanted = tidy(base);
		if (!wanted) {
			wrong = true;
			return input?.focus();
		}
		if (!isListed(wanted)) {
			const r = await remember(wanted);
			if (!r.ok) return toast(notSaved(r));
		}
		typed = '';
		toast(t('instance.added'));
	}
	const isListed = (base: string) => own.includes(base) || KNOWN_INSTANCES.some((k) => k.base === base);
	async function remove(base: string) {
		const { instance } = settings.current;
		const r = await settings.set({ instances: own.filter((b) => b !== base), instance: instance === base ? '' : instance });
		if (!r.ok) return toast(t('fail.notRemoved'));
		if (picked === base) picked = used ?? KNOWN_INSTANCES[0].base;
	}

	/** The address was not accepted. */
	let wrong = $state(false);
	/** Why the instance was not turned on. */
	let refused = $state<RouterCode | null>(null);
	let checking = $state(false);
	/** The address the check or the reason is about. */
	let tried = $state('');
	let busy = $state(false);
	let input = $state<HTMLInputElement>();
	const question = questions();

	/** Counts what the user does here, so that a check that comes too late changes nothing. */
	let edition = 0;
	function edited() {
		edition++;
		wrong = false;
		refused = null;
		checking = false;
	}
	$effect(() => () => void edition++);
	function pick(base: string) {
		if (busy) return;
		edited();
		typed = '';
		if (base === used) return;
		picked = base;
		void use();
	}
	/** Said in the row it is about, so that it is seen in a long list too. */
	const news = $derived(
		checking ? t(netOf(tried) === 'web' ? 'instance.checking' : 'instance.checkingLong') : refused ? whyNot(tried, refused) : null
	);
	const sub = (base: string, otherwise: string) =>
		news && tried === base ? news : base === used ? t('instance.inUse') : otherwise;

	/** Turned on only once it has answered, so that nobody is left with an app that shows nothing. */
	async function use(confirmed = false): Promise<void> {
		if (checking || busy) return;
		edited();
		const mine = edition;
		const wanted = base;
		tried = wanted;
		checking = true;
		let code: RouterCode | null = 'IO';
		let images: ImageForm | null = null;
		try {
			({ code, images } = await Router.testRoute({ config: { mode: 'instance', base: wanted }, confirmed }));
		} catch {
			// Said below, like any other failure.
		}
		if (mine !== edition) return;
		checking = false;
		if (code === null) return apply({ mode: 'instance', base: wanted, images: images ?? undefined }, confirmed);
		if (code === 'NEEDS_CONFIRM') {
			return question.ask({
				title: t('instance.useTitle', { name: shortHost(wanted) }),
				text: t('instance.useText'),
				action: t('instance.useAction'),
				run: () => use(true)
			});
		}
		if (code !== 'INVALID_ROUTE') return void (refused = code);
		wrong = true;
		await tick();
		input?.focus();
	}

	async function apply(config: RouteConfig, confirmed = false) {
		if (busy) return;
		busy = true;
		const before = used;
		try {
			route.put(await Router.setRoute({ config, confirmed }));
			// The router tidies addresses; the list shows what is really in use.
			if (used) {
				picked = used;
				typed = '';
				if (!KNOWN_INSTANCES.some((k) => k.base === used) && !settings.current.instances.includes(used)) void remember(used);
			}
			// So that it need not be typed again.
			else if (before) void settings.set({ instance: before });
			toast(used ? t('instance.nowUsing', { name: shortHost(used) }) : t('instance.off'));
		} catch (e) {
			if (codeOf(e) === 'NEEDS_CONFIRM') {
				question.ask({
					title: t('instance.offTitle'),
					text: t('instance.offText'),
					action: t('all.turnOff'),
					run: () => apply(config, true)
				});
			} else toast(t('fail.notChanged'));
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>{t('place.instance')}</title></svelte:head>

<Header title={t('place.instance')} back sticky />
<main data-screen="settings-instance" class="set">
	{#if route.failed}
		<p class="lead">{t('instance.failed')}</p>
	{:else if now}
		<p class="lead">
			{ask ? sentences(whyAsk(ask), t('instance.ask')) : t('instance.text')}
		</p>
		{#if !ask}
			<Switch label={t('instance.use')} checked={used !== null} disabled={checking || busy} onchange={(on) => (on ? use() : apply({ mode: 'direct' }))} />
		{/if}
		<p role="status" class={['result', { bad: refused }]}>
			{#if news && !isListed(tried)}{news}{/if}
		</p>

		<div class="known" aria-live="polite">
			{#each KNOWN_INSTANCES as k (k.base)}
				<Row
					title={netOf(k.base) === 'i2p' ? t('instance.i2pName') : shortHost(k.base)}
					sub={sub(k.base, t(netOf(k.base) === 'i2p' ? 'instance.onI2p' : 'instance.onWeb'))}
					problem={refused !== null && tried === k.base}
					checked={used === k.base}
					onclick={() => pick(k.base)}
				/>
			{/each}
			{#each own as b (b)}
				<Row
					title={shortHost(b)}
					sub={sub(b, needs(netOf(b)) ?? t('instance.onWeb'))}
					problem={refused !== null && tried === b}
					checked={used === b}
					onclick={() => pick(b)}
				>
					{#snippet end()}
						{#if b !== used}<IconButton name="close" size={18} label={t('home.remove', { name: shortHost(b) })} onclick={() => remove(b)} />{/if}
					{/snippet}
				</Row>
			{/each}
		</div>
		<Field label={t('instance.address')} dir="ltr" type="url" bind:value={typed} bind:input maxlength={400} error={wrong ? addressProblem(base) : null} oninput={edited} />
		{#if typed.trim() !== ''}<div class="add"><Button onclick={add}>{t('instance.add')}</Button></div>{/if}
		{#if hostOf(about)}
			<p class="about">{#if !known && needs(netOf(about))}<b>{needs(netOf(about))}</b>{' '}{/if}{operatorSees(about)}</p>
		{/if}

		{#if ask}
			<div class="buttons"><Button onclick={() => apply({ mode: 'direct' }, true)}>{t('instance.without')}</Button></div>
		{/if}
	{/if}
</main>

<Confirm
	open={question.open}
	title={question.last?.title ?? ''}
	text={question.last?.text ?? ''}
	action={question.last?.action ?? ''}
	onconfirm={() => void question.last?.run()}
	onclose={question.close}
/>

<style>
	.known {
		margin-bottom: 16px;
	}
	.add {
		margin-top: 12px;
	}
	.about {
		margin-top: 12px;
		color: var(--ink-2);
	}
	b {
		color: var(--ink);
		font-weight: 550;
	}
	.buttons {
		margin-top: 20px;
	}
	.result:not(:empty) {
		padding-block: 4px 12px;
	}
	.bad {
		color: var(--danger);
	}
</style>
