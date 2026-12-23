<script lang="ts">
	import { Button } from '../ui/index.ts';
	import { app, boot } from './app.svelte.ts';
	import OldLibrary from './OldLibrary.svelte';
	import Trouble from './Trouble.svelte';

	const full = $derived(app.report?.reason === 'full');
</script>

<Trouble
	title="Your library isn't moved yet"
	text={full
		? "The phone's storage is full. Everything you saved is still here. Free some space, then try again."
		: "That didn't work this time. Everything you saved is still here."}
>
	<Button kind="main" onclick={() => boot()}>Try again</Button>
	<Button onclick={() => boot({ skipMove: true })}>Go on without it for now</Button>
	{#snippet more()}
		<OldLibrary title="What you saved before" text="You can look at it and download pictures for now." />
	{/snippet}
</Trouble>
