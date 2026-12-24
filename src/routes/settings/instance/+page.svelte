<script lang="ts">
	import { sentences, t } from '$lib/i18n/index.svelte.ts';
	import { tick } from 'svelte';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { hostOf, instanceOf, netOf, shortHost, whyAsk } from '$lib/instance.ts';
	import { codeOf, Router, type ImageForm, type RouteConfig } from '$lib/native/index.ts';
	import { Button, Confirm, Field, Header, Row, Switch, toast } from '$lib/ui/index.ts';
	import { questions } from '../question.svelte.ts';
	import { watchRoute } from '../route.svelte.ts';
	import { addressProblem, KNOWN_INSTANCES, needs, operatorSees, testText } from './explain.ts';

	const route = watchRoute();
	const now = $derived(route.state);
	const used = $derived(instanceOf(now?.config));
	/** Nothing loads until the user has chosen. */
	const ask = $derived(now?.blocked ?? null);

	// What is being filled in. Nothing here is in use until the switch or the button is tapped.
	let address = $state(settings.current.instance || KNOWN_INSTANCES[0].base);
	let filled = false;
	$effect(() => {
		if (!now || filled) return;
		filled = true;
		if (used) address = used;
	});
	const base = $derived(address.trim().replace(/\/$/, ''));
	const net = $derived(netOf(base));

	let problem = $state<string | null>(null);
	let result = $state.raw<{ ok: boolean; text: string } | null>(null);
	let busy = $state<'test' | 'use' | null>(null);
	let input = $state<HTMLInputElement>();
	const question = questions();
	/** What tests found out about the form of picture addresses. */
	const forms = new Map<string, ImageForm>(KNOWN_INSTANCES.map((k) => [k.base, k.images]));

	/** Counts the changes to the field, so that a late test result is not shown for something else. */
	let edition = 0;
	function edited() {
		edition++;
		problem = null;
		result = null;
	}
	function pick(known: string) {
		address = known;
		edited();
	}
	async function wrong(text: string) {
		problem = addressProblem(text);
		await tick();
		input?.focus();
	}

	async function apply(config: RouteConfig, confirmed = false) {
		if (busy) return;
		busy = 'use';
		const before = used;
		try {
			route.put(await Router.setRoute({ config, confirmed }));
			problem = result = null;
			// The router tidies addresses; the field shows what is really in use.
			if (used) address = used;
			// So that it need not be typed again.
			else if (before) void settings.set({ instance: before });
			toast(used ? t('instance.nowUsing', { name: shortHost(used) }) : t('instance.off'));
		} catch (e) {
			const to = instanceOf(config);
			switch (codeOf(e)) {
				case 'INVALID_ROUTE':
					await wrong(to ?? '');
					break;
				case 'NEEDS_CONFIRM':
					question.ask({
						title: to ? t('instance.useTitle', { name: shortHost(to) }) : t('instance.offTitle'),
						text: t(to ? 'instance.useText' : 'instance.offText'),
						action: t(to ? 'instance.useAction' : 'all.turnOff'),
						run: () => apply(config, true)
					});
					break;
				default:
					toast(t('fail.notChanged'));
			}
		} finally {
			busy = null;
		}
	}
	const configOf = (text: string): RouteConfig => ({ mode: 'instance', base: text, images: forms.get(text) });
	const use = () => apply(configOf(base));

	async function test(confirmed = false) {
		if (busy) return;
		const mine = edition;
		const tested = base;
		busy = 'test';
		result = null;
		try {
			const { ok, code, ms, images } = await Router.testRoute({ config: configOf(tested), confirmed });
			if (images) forms.set(tested, images);
			if (mine !== edition) return;
			if (code === 'INVALID_ROUTE') await wrong(tested);
			else if (code === 'NEEDS_CONFIRM') {
				question.ask({
					title: t('instance.testTitle', { name: shortHost(tested) }),
					text: t('instance.testText'),
					action: t('instance.test'),
					run: () => test(true)
				});
			} else result = { ok, text: testText(tested, code, ms) };
		} catch {
			if (mine === edition) result = { ok: false, text: t('instance.testFailed') };
		} finally {
			busy = null;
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
			<Switch label={t('instance.use')} checked={used !== null} onchange={(on) => (on ? use() : apply({ mode: 'direct' }))} />
		{/if}

		<div class="known">
			{#each KNOWN_INSTANCES as k (k.base)}
				<Row
					title={shortHost(k.base)}
					sub={t(netOf(k.base) === 'i2p' ? 'instance.onI2p' : 'instance.onWeb')}
					checked={base === k.base}
					onclick={() => pick(k.base)}
				/>
			{/each}
		</div>
		<Field label={t('instance.address')} dir="ltr" type="url" bind:value={address} bind:input maxlength={400} error={problem} oninput={edited} />
		{#if hostOf(base)}
			<p class="about">{#if needs(net)}<b>{needs(net)}</b>{' '}{/if}{operatorSees(base)}</p>
		{/if}

		<div class="buttons">
			{#if ask || (used !== null && used !== base)}
				<Button kind="main" busy={busy === 'use'} onclick={use}>{t('instance.useThis')}</Button>
			{/if}
			<Button busy={busy === 'test'} onclick={() => test()}>{t('instance.test')}</Button>
			{#if ask}<Button onclick={() => apply({ mode: 'direct' }, true)}>{t('instance.without')}</Button>{/if}
		</div>
		<p role="status" class={['result', { bad: result && !result.ok }]}>
			{#if busy === 'test'}{t(net === 'web' ? 'instance.testing' : 'instance.testingLong')}{:else}{result?.text}{/if}
		</p>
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
	.about {
		margin-top: 12px;
		color: var(--ink-2);
	}
	b {
		color: var(--ink);
		font-weight: 550;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 20px;
	}
	.buttons :global(.main) {
		flex: 1 1 auto;
	}
	.result {
		margin-top: 12px;
	}
	.bad {
		color: var(--danger);
	}
</style>
