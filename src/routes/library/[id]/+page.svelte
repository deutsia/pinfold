<script lang="ts">
	import { page } from '$app/state';
	import { collectionId } from '../parts/local.ts';
	import CollectionScreen from '../parts/CollectionScreen.svelte';

	const param = $derived(page.params.id ?? '');
</script>

{#key param}
	<CollectionScreen id={collectionId(param)} all={param === 'all'} />
{/key}
