<script lang="ts">
	import { tick } from 'svelte';
	import { app } from '$lib/app/index.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { hostOf, instanceOf, netOf, shortHost, WHY_ASK } from '$lib/instance.ts';
	import { codeOf, Router, type ImageForm, type RouteConfig } from '$lib/native/index.ts';
	import { Button, Confirm, Field, Header, Row, Switch, toast } from '$lib/ui/index.ts';
	import { questions } from '../question.svelte.ts';
	import { watchRoute } from '../route.svelte.ts';
	import { addressProblem, KNOWN_INSTANCES, NEEDS, operatorSees, testText } from './explain.ts';

	const route = watchRoute();
	const now = $derived(route.state);
	const used = $derived(instanceOf(now?.config));
	/** Nothing loads until the user has chosen. Before the first start that is no news. */
	const ask = $derived(now?.blocked && !(app.firstRun && now.blocked === 'unset') ? now.blocked : null);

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
			toast(used ? `Now using ${shortHost(used)}` : 'Instance turned off');
		} catch (e) {
			const to = instanceOf(config);
			switch (codeOf(e)) {
				case 'INVALID_ROUTE':
					await wrong(to ?? '');
					break;
				case 'NEEDS_CONFIRM':
					question.ask({
						title: to ? `Use ${shortHost(to)}?` : 'Turn the instance off?',
						text: `${to ? 'Whoever runs it' : 'Pinterest'} will then see your internet address.`,
						action: to ? 'Use it' : 'Turn off',
						run: () => apply(config, true)
					});
					break;
				default:
					toast('Not changed. The phone could not store it.');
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
					title: `Test ${shortHost(tested)}?`,
					text: 'The test shows your internet address to whoever runs it.',
					action: 'Test',
					run: () => test(true)
				});
			} else result = { ok, text: testText(tested, code, ms) };
		} catch {
			if (mine === edition) result = { ok: false, text: 'The test could not run. Try again.' };
		} finally {
			busy = null;
		}
	}
</script>

<svelte:head><title>Binternet instance</title></svelte:head>

<Header title="Binternet instance" back sticky />
<main data-screen="settings-instance" class="set">
	{#if route.failed}
		<p class="lead">This setting could not be read. Close Pinfold and open it again.</p>
	{:else if now}
		<p class="lead">
			{#if ask}
				{WHY_ASK[ask]} Pick another one, or go on without. Without one, Pinterest sees your internet address.
			{:else}
				An instance is a website that gets pictures from Pinterest for you. Search and pictures work through it, but not boards, people
				or videos.
			{/if}
		</p>
		{#if !ask}
			<Switch label="Use an instance" checked={used !== null} onchange={(on) => (on ? use() : apply({ mode: 'direct' }))} />
		{/if}

		<div class="known">
			{#each KNOWN_INSTANCES as k (k.base)}
				<Row
					title={shortHost(k.base)}
					sub={netOf(k.base) === 'i2p' ? 'On I2P' : 'On the open web'}
					checked={base === k.base}
					onclick={() => pick(k.base)}
				/>
			{/each}
		</div>
		<Field label="Address" type="url" bind:value={address} bind:input maxlength={400} error={problem} oninput={edited} />
		{#if hostOf(base)}
			<p class="about">{#if NEEDS[net]}<b>{NEEDS[net]}</b>{' '}{/if}{operatorSees(base)}</p>
		{/if}

		<div class="buttons">
			{#if ask || (used !== null && used !== base)}
				<Button kind="main" busy={busy === 'use'} onclick={use}>Use this instance</Button>
			{/if}
			<Button busy={busy === 'test'} onclick={() => test()}>Test</Button>
			{#if ask}<Button onclick={() => apply({ mode: 'direct' }, true)}>Go on without</Button>{/if}
		</div>
		<p role="status" class={['result', { bad: result && !result.ok }]}>
			{#if busy === 'test'}Testing. This can take {net === 'web' ? 'a few seconds' : 'up to a minute'}.{:else}{result?.text}{/if}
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
