<script lang="ts">
	import { page } from '$app/state';
	import { goBack, goToPlace, place } from '$lib/app/index.ts';
	import { copyDetails } from '$lib/app/details.ts';
	import Trouble from '$lib/app/Trouble.svelte';
	import { Button } from '$lib/ui/index.ts';

	const missing = $derived(page.status === 404);
</script>

<Trouble
	title={missing ? 'There is nothing here' : 'This screen could not open'}
	text={missing ? 'Pinfold has no screen for this address.' : 'Something in Pinfold went wrong. What you saved is not affected.'}
>
	{#if place.canGoBack}<Button kind="main" onclick={goBack}>Go back</Button>{/if}
	<Button kind={place.canGoBack ? 'plain' : 'main'} onclick={() => goToPlace('home')}>Go to Home</Button>
	{#if !missing}<Button onclick={() => copyDetails(`screen status ${page.status}`)}>Copy details</Button>{/if}
</Trouble>
