<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '../ui/index.ts';
	import { copyDetails } from './details.ts';
	import { goBack, goToPlace, place } from './moves.svelte.ts';
	import Trouble from './Trouble.svelte';

	/** In place of one screen that stopped. The bar and the other screens go on working. */
	let { error, retry }: { error: unknown; retry: () => void } = $props();
</script>

<Trouble title="This screen stopped working" text="Something in Pinfold went wrong here. What you saved is not affected.">
	<Button kind="main" onclick={retry}>Try again</Button>
	{#if place.canGoBack}<Button onclick={goBack}>Go back</Button>{:else}<Button onclick={() => goToPlace('library')}>Open Library</Button>{/if}
	<Button onclick={() => copyDetails(`screen ${page.route.id}`, error)}>Copy details</Button>
</Trouble>
