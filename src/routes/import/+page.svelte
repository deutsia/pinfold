<script lang="ts">
	import { page } from '$app/state';
	import ImportScreen from './parts/ImportScreen.svelte';

	/**
	 * A code, link or share text that came from outside: /import?code=... It is only read here.
	 * Nothing is fetched or saved until the user says so.
	 */
	const incoming = $derived([...page.url.searchParams.values()][0] ?? '');
</script>

<svelte:head><title>Import</title></svelte:head>

{#key incoming}
	<ImportScreen {incoming} />
{/key}
