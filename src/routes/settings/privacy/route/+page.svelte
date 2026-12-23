<script lang="ts">
	import { tick } from 'svelte';
	import { slide } from 'svelte/transition';
	import { codeOf, Router, type RouteConfig, type RouteState } from '$lib/native/index.ts';
	import { Button, Confirm, Field, Header, Icon, reducedMotion, Row, toast } from '$lib/ui/index.ts';
	import Choice from '../../Choice.svelte';
	import { questions } from '../../question.svelte.ts';
	import { radioKeys } from '../../radio.ts';
	import { watchRoute } from '../../route.svelte.ts';
	import {
		addressProblem, BLOCKED, facts, hostOf, KNOWN_INSTANCES, MODE_NAMES, netOf, revealsTo, routeName, shortHost, testText, TOR_PORT, type Mode
	} from '../explain.ts';

	const route = watchRoute();
	const now = $derived(route.state);

	const MODES: { mode: Mode; sub: string }[] = [
		{ mode: 'direct', sub: 'Pinterest sees your internet address' },
		{ mode: 'tor', sub: 'Hides your address. Needs a Tor app' },
		{ mode: 'proxy', sub: 'The proxy sees your address, Pinterest does not' },
		{ mode: 'instance', sub: 'Only search and pictures. Also through Tor or I2P' }
	];

	// What is being filled in. Nothing here is in use until the button is pressed.
	let picked = $state<Mode | null>(null);
	let torPort = $state(String(TOR_PORT));
	let proxyType = $state<'socks5' | 'http'>('socks5');
	let host = $state('');
	let proxyPort = $state('');
	let base = $state('');
	let byPath = $state(false);

	/** The fields start with what is in use. */
	let filled = false;
	$effect(() => {
		if (!now || filled) return;
		filled = true;
		const c = now.config;
		picked = c?.mode ?? null;
		if (c?.mode === 'tor') torPort = String(c.port);
		if (c?.mode === 'proxy') [proxyType, host, proxyPort] = [c.type, c.host, String(c.port)];
		if (c?.mode === 'instance') [base, byPath] = [c.base, c.images === 'path'];
	});

	type Problems = { port?: string; host?: string; base?: string };
	let problems = $state.raw<Problems>({});
	let result = $state.raw<{ ok: boolean; text: string } | null>(null);
	let busy = $state<'test' | 'use' | null>(null);
	const question = questions();

	/** Counts the changes to the fields, so that a late test result is not shown for something else. */
	let edition = 0;
	function edited() {
		edition++;
		problems = {};
		result = null;
	}

	const portOf = (text: string) => (/^\d{1,5}$/.test(text.trim()) ? Number(text) : 0);
	const draft = $derived.by((): RouteConfig | null => {
		switch (picked) {
			case 'direct':
				return { mode: 'direct' };
			case 'tor':
				return { mode: 'tor', port: portOf(torPort) };
			case 'proxy':
				return { mode: 'proxy', type: proxyType, host: host.trim().toLowerCase(), port: portOf(proxyPort) };
			case 'instance':
				return { mode: 'instance', base: base.trim().replace(/\/$/, ''), images: byPath ? 'path' : 'query' };
			case null:
				return null;
		}
	});
	const same = (a: RouteConfig | null, b: RouteConfig | null) =>
		!!a && !!b && a.mode === b.mode && Object.entries(a).every(([k, v]) => (b as Record<string, unknown>)[k] === v);
	const inUse = $derived(same(draft, now?.config ?? null));
	const about = $derived(picked && facts(picked, netOf(base)));
	/** The router refuses to test direct while another route was in use: the test itself would show the address. */
	const canTest = $derived(picked !== 'direct' || inUse || now?.blocked === 'unset');

	async function pick(mode: Mode, button: HTMLElement) {
		if (mode === picked) return;
		const before = button.getBoundingClientRect().top;
		picked = mode;
		edited();
		await tick();
		// Details above it have gone. What was tapped stays under the finger.
		window.scrollBy(0, button.getBoundingClientRect().top - before);
	}

	let page: HTMLElement;
	async function wrong(p: Problems) {
		problems = p;
		await tick();
		page.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
	}
	const PORT = 'A number from 1 to 65535';
	function badPort(): boolean {
		const port = draft && 'port' in draft ? draft.port : 1;
		return port < 1 || port > 65535;
	}
	/** What the router says no to, next to the field it is about. The typed text stays. */
	function refused(c: RouteConfig): Problems {
		if (c.mode === 'instance') return { base: addressProblem(c.base) };
		if (c.mode === 'proxy') {
			return { host: c.host === '' ? 'Type the name or number of the proxy.' : 'Only a name or number, such as 127.0.0.1. Without http:// and without the port.' };
		}
		return { port: PORT };
	}

	/** Runs `go` at once, or after a question when somebody new would learn the real address. */
	function guarded(c: RouteConfig, state: RouteState, testing: boolean, go: () => Promise<void>) {
		const who = revealsTo(state, c);
		if (!who) return void go();
		question.ask(testing
			? { title: 'Show your address for a test?', text: `The test connects without your present route. It shows your internet address to ${who}.`, action: 'Test anyway', run: go }
			: {
					title: `Use ${c.mode === 'direct' ? 'a direct connection' : routeName(c)}?`,
					text: `From now on ${who} sees your internet address.`,
					action: c.mode === 'direct' ? 'Use direct connection' : 'Use this connection',
					run: go
				});
	}

	function use() {
		const c = draft;
		if (!c || !now || busy) return;
		if (badPort()) return void wrong({ port: PORT });
		if (c.mode === 'instance' && c.base === '') return void wrong(refused(c));
		if (c.mode === 'proxy' && c.host === '') return void wrong(refused(c));
		guarded(c, now, false, () => apply(c, revealsTo(now, c) !== null));
	}
	async function apply(c: RouteConfig, confirmed: boolean) {
		busy = 'use';
		try {
			route.put(await Router.setRoute({ config: c, confirmDirect: c.mode === 'direct' && confirmed }));
			const kept = route.state?.config;
			// The router tidies addresses; the field shows what is really in use.
			if (kept?.mode === 'instance') base = kept.base;
			result = null;
			problems = {};
			toast(kept ? `Now in use: ${routeName(kept)}` : 'Not changed. Try again.');
		} catch (e) {
			switch (codeOf(e)) {
				case 'INVALID_ROUTE':
					await wrong(refused(c));
					break;
				case 'NEEDS_CONFIRM':
					question.ask({
						title: 'Use a direct connection?',
						text: 'From now on Pinterest sees your internet address.',
						action: 'Use direct connection',
						run: () => apply(c, true)
					});
					break;
				default:
					toast('Not changed. The phone could not store it.');
			}
		} finally {
			busy = null;
		}
	}

	function test() {
		const c = draft;
		if (!c || !now || busy) return;
		if (badPort()) return void wrong({ port: PORT });
		guarded(c, now, true, () => run(c));
	}
	async function run(c: RouteConfig) {
		const mine = edition;
		busy = 'test';
		result = null;
		try {
			const { ok, code, ms } = await Router.testRoute({ config: c });
			if (mine !== edition) return;
			if (code === 'INVALID_ROUTE') await wrong(refused(c));
			else result = { ok, text: testText(c, code, ms) };
		} catch {
			if (mine === edition) result = { ok: false, text: 'The test could not run. Try again.' };
		} finally {
			busy = null;
		}
	}

	function choose(known: (typeof KNOWN_INSTANCES)[number]) {
		base = known.base;
		byPath = known.images === 'path';
		edited();
	}

	const open = () => ({ duration: reducedMotion() ? 0 : 200 });
</script>

<svelte:head><title>Route</title></svelte:head>

<Header title="Route" back sticky />
<main data-screen="settings-route" class="set" bind:this={page}>
	{#if route.failed}
		<p class="lead">The connection setting could not be read. Close Pinfold and open it again.</p>
	{:else if now}
		<p class="lead">
			{#if now.blocked}
				{BLOCKED[now.blocked]}
			{:else}
				How Pinfold reaches pictures. It never changes this by itself.
			{/if}
		</p>

		<div role="radiogroup" aria-label="Route" tabindex="-1" class="group" onkeydown={radioKeys}>
			{#each MODES as { mode, sub }, i (mode)}
				<div class={['option', { on: picked === mode }]}>
					<button
						type="button"
						role="radio"
						aria-checked={picked === mode}
						tabindex={picked === mode || (picked === null && i === 0) ? 0 : -1}
						onclick={(e) => pick(mode, e.currentTarget)}
					>
						<span class="text">
							<span class="type-body name">{MODE_NAMES[mode]}</span>
							<span class="type-small sub">{sub}</span>
							{#if now.config?.mode === mode}<span class="type-tiny used">In use</span>{/if}
						</span>
						{#if picked === mode}<span class="tick"><Icon name="check" /></span>{/if}
					</button>
				</div>
				{#if picked === mode && about}
					<!-- Sits in the group for the eye; the radio button before it names it. -->
					<section aria-label="{MODE_NAMES[mode]}: details" in:slide={open()}>
						{#if about.needs}<p class="needs">{about.needs}</p>{/if}

						{#if mode === 'tor'}
							<Field label="Port" bind:value={torPort} inputmode="numeric" maxlength={5} error={problems.port} oninput={edited} />
						{:else if mode === 'proxy'}
							<Choice
								label="Kind"
								options={[{ value: 'socks5', label: 'SOCKS5' }, { value: 'http', label: 'HTTP' }]}
								value={proxyType}
								onchange={(v) => {
									proxyType = v;
									edited();
								}}
							/>
							<div class="pair">
								<Field label="Name or number" bind:value={host} inputmode="url" maxlength={253} error={problems.host} oninput={edited} />
								<Field label="Port" bind:value={proxyPort} inputmode="numeric" maxlength={5} error={problems.port} oninput={edited} />
							</div>
						{:else if mode === 'instance'}
							<Field label="Address" type="url" bind:value={base} maxlength={400} error={problems.base} oninput={edited} />
							<div class="known">
								{#each KNOWN_INSTANCES as k (k.base)}
									<Row title={shortHost(hostOf(k.base))} sub={k.note} checked={base === k.base} onclick={() => choose(k)} />
								{/each}
								<Row
									title="Other form of picture address"
									sub="Try it when a search works but its pictures do not load"
									checked={byPath}
									onclick={() => {
										byPath = !byPath;
										edited();
									}}
								/>
							</div>
						{/if}

						<h3 class="type-label">Who sees what</h3>
						<dl>
							{#each about.sees as s (s.who)}
								<div><dt>{s.who}</dt><dd>{s.what}</dd></div>
							{/each}
						</dl>
						<h3 class="type-label">What works</h3>
						<p class="plain">{about.works}</p>
						<h3 class="type-label">Good to know</h3>
						{#each about.know as line (line)}<p class="plain">{line}</p>{/each}

						<div class="buttons">
							{#if inUse}
								<p class="current"><Icon name="check" size={20} />In use now</p>
							{:else}
								<Button kind="main" busy={busy === 'use'} onclick={use}>
									{mode === 'direct' ? 'Use direct connection' : mode === 'instance' ? 'Use this instance' : mode === 'proxy' ? 'Use this proxy' : 'Use Tor'}
								</Button>
							{/if}
							{#if canTest}<Button busy={busy === 'test'} onclick={test}>Test</Button>{/if}
						</div>
						<div role="status" class="result">
							{#if busy === 'test'}
								<p>Testing. This can take {mode === 'direct' ? 'a few seconds' : 'up to a minute'}.</p>
							{:else if result}
								<p class={{ bad: !result.ok }}>{result.text}</p>
							{:else if canTest}
								<p class="type-small">A test searches once for “flowers” on this route.</p>
							{:else}
								<p class="type-small">A test is possible once direct is in use, because it shows your address.</p>
							{/if}
						</div>
					</section>
				{/if}
			{/each}
		</div>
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
	.group {
		outline: none;
	}
	.option:not(.on) {
		border-bottom: 1px solid var(--line);
	}
	.option button {
		display: flex;
		align-items: center;
		gap: 14px;
		width: calc(100% + 32px);
		min-height: 64px;
		margin-inline: -16px;
		padding: 10px 16px;
		text-align: start;
		cursor: pointer;
		transition: background-color 80ms linear;
	}
	.option button:active {
		background: var(--sunk);
	}
	.option button:focus-visible {
		outline-offset: -4px;
		border-radius: 10px;
	}
	.text {
		flex: 1;
		min-width: 0;
	}
	.text span {
		display: block;
	}
	.on .name {
		font-weight: 650;
	}
	.sub,
	.used {
		color: var(--ink-2);
	}
	.used {
		margin-top: 2px;
		color: var(--ink);
	}
	.tick {
		color: var(--accent);
	}
	section {
		margin-bottom: 8px;
		padding-bottom: 20px;
		border-bottom: 1px solid var(--line);
	}
	.needs {
		margin-bottom: 12px;
		padding: 12px 14px;
		border-radius: 10px;
		background: var(--sunk);
	}
	.pair {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.5rem), 1fr));
		gap: 12px;
		margin-top: 12px;
	}
	.known {
		margin-top: 4px;
	}
	h3 {
		margin-top: 20px;
		padding-bottom: 2px;
	}
	dl div {
		padding-block: 6px;
	}
	dt {
		font-weight: 550;
	}
	dd,
	.plain {
		color: var(--ink-2);
	}
	.plain {
		padding-block: 4px;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin-top: 20px;
	}
	.buttons :global(.main) {
		flex: 1 1 auto;
	}
	.current {
		flex: 1 1 auto;
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 48px;
		font-weight: 600;
	}
	.result {
		margin-top: 12px;
		color: var(--ink);
	}
	.result .type-small {
		color: var(--ink-2);
	}
	.result .bad {
		color: var(--danger);
	}
</style>
