<script lang="ts">
	import type { PersonRef } from '$lib/api/types.ts';
	import { hidden } from '$lib/data/hidden.svelte.ts';
	import { Button, toast } from '$lib/ui/index.ts';

	let { person }: { person: PersonRef } = $props();

	async function show() {
		const r = await hidden.unhide('person', person.username);
		if (!r.ok) toast('Not changed. Try again.');
	}
</script>

<div role="status">
	<p class="type-section">You have hidden {person.name || person.username}.</p>
	<p class="more">Their pictures don't show up. What you saved is still in your library.</p>
	<Button onclick={show}>Show again</Button>
</div>

<style>
	div {
		max-width: 32rem;
		padding: 24px 16px;
	}
	.more {
		margin: 8px 0 24px;
		color: var(--ink-2);
	}
</style>
