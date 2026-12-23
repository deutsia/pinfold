<script lang="ts">
	import { eraseOldCopies } from '../data/migrate.ts';
	import { Device } from '../native/index.ts';
	import { Button, Confirm, toast } from '../ui/index.ts';
	import { boot } from './app.svelte.ts';
	import { copyDetails } from './details.ts';
	import OldLibrary from './OldLibrary.svelte';
	import Trouble from './Trouble.svelte';

	let erasing = $state(false);

	async function erase() {
		try {
			await Device.eraseAll();
			// On a phone the app has ended by now.
			eraseOldCopies();
			await boot();
		} catch {
			toast('Not erased. You can clear the data of Pinfold in the settings of the phone.');
		}
	}
</script>

<Trouble
	title="Pinfold cannot read its storage"
	text="Nothing was changed or deleted. Try again, and if that does not help, restart the phone."
>
	<Button kind="main" onclick={() => boot()}>Try again</Button>
	<Button onclick={() => copyDetails('storage cannot be read')}>Copy details</Button>
	<Button kind="danger" onclick={() => (erasing = true)}>Erase everything</Button>
	{#snippet more()}
		<OldLibrary title="An older copy" text="From before the last big update. You can look at it and download pictures." />
	{/snippet}
</Trouble>
<Confirm
	open={erasing}
	title="Erase everything?"
	text="This deletes your library, history and settings in Pinfold for good. Pictures you downloaded to the gallery stay."
	action="Erase everything"
	danger
	onconfirm={erase}
	onclose={() => (erasing = false)}
/>
