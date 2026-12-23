<script lang="ts">
	import { page } from '$app/state';
	import BoardScreen from './BoardScreen.svelte';

	const username = $derived(page.params.username ?? '');
	const slug = $derived(page.params.slug ?? '');
</script>

{#key `${username}/${slug}`}
	<BoardScreen {username} {slug} />
{/key}
