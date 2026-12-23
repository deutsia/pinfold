<script lang="ts">
	import { page } from '$app/state';
	import { app } from '$lib/app/index.ts';
	import Hello from './Hello.svelte';
	import Topics from './Topics.svelte';

	// The second page is only for those who tapped the button on the first.
	const topics = $derived(page.url.searchParams.get('step') === 'topics' && !app.firstRun);
</script>

{#if topics}<Topics />{:else}<Hello />{/if}
