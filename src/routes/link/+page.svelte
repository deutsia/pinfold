<script lang="ts">
	import { page } from '$app/state';
	import LinkScreen from './LinkScreen.svelte';

	const url = $derived(page.url.searchParams.get('to') ?? '');
</script>

{#key url}<LinkScreen {url} />{/key}
