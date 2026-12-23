<script lang="ts">
	import { goto } from '$app/navigation';
	import { agree, app } from '$lib/app/index.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { Button, Switch } from '$lib/ui/index.ts';
	import { whoSees } from './connection.ts';
	import Rose from './Rose.svelte';

	let keep = $state(settings.current.recentSearches);
	let busy = $state(false);
	let problem = $state<string | null>(null);

	const config = $derived(app.route?.config ?? null);
	const canStart = $derived(config !== null || app.route?.blocked === 'unset');

	async function start() {
		busy = true;
		problem = null;
		const r = await agree(keep);
		busy = false;
		if (r.ok) return goto('/welcome?step=topics');
		problem =
			r.reason === 'full'
				? "The phone's storage is full, so your choice could not be stored. Free some space and try again."
				: r.reason === 'route'
					? 'The connection could not be set. Choose one first.'
					: 'Your choice could not be stored. Try again.';
	}
</script>

<main data-screen="welcome">
	<Rose />
	<h1>Pictures, without an account.</h1>
	<ul>
		<li>{whoSees(config)}</li>
		<li>What you save stays on this phone.</li>
		<li>Pinfold collects no statistics about you.</li>
	</ul>
	<Switch label="Keep recent searches and history on this phone" checked={keep} onchange={(on) => (keep = on)} />
	<div class="buttons">
		{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
		{#if canStart}
			<Button kind="main" wide {busy} onclick={start}>Start</Button>
			<Button wide onclick={() => goto('/settings/privacy')}>
				{config && config.mode !== 'direct' ? 'Change the connection' : 'Choose a connection first'}
			</Button>
		{:else}
			<Button kind="main" wide onclick={() => goto('/settings/privacy')}>Choose a connection</Button>
		{/if}
	</div>
</main>

<style>
	main {
		display: flex;
		flex-direction: column;
		min-height: 100dvh;
		max-width: 32rem;
		margin-inline: auto;
		padding: calc(40px + var(--safe-top)) calc(16px + var(--safe-right)) calc(16px + var(--safe-bottom))
			calc(16px + var(--safe-left));
	}
	h1 {
		margin-top: 28px;
		font-size: 2.25rem;
		line-height: 2.5rem;
		font-weight: 650;
		letter-spacing: -0.025em;
		text-wrap: balance;
	}
	ul {
		margin-block: 20px 12px;
		display: grid;
		gap: 10px;
		color: var(--ink-2);
	}
	.buttons {
		display: grid;
		gap: 8px;
		margin-top: auto;
		padding-top: 24px;
	}
	.problem {
		color: var(--danger);
	}
</style>
