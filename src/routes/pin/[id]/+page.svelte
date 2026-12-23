<script lang="ts">
	import { navigating, page } from '$app/state';
	import PinScreen from '$lib/pin/PinScreen.svelte';
</script>

{#key page.params.id}
	<PinScreen id={page.params.id ?? ''} given={page.state.pin} cameBack={navigating.type === 'popstate'} />
{/key}
