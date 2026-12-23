<script lang="ts">
	import { page } from '$app/state';
	import PersonScreen from './PersonScreen.svelte';

	const username = $derived(page.params.username ?? '');
</script>

{#key username}
	<PersonScreen {username} />
{/key}
