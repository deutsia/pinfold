<script lang="ts">
	import type { PersonRef } from '$lib/api/types.ts';
	import { IconButton, Row, Sheet } from '$lib/ui/index.ts';
	import { hideEverything } from './shared.ts';

	interface Props {
		title: string;
		onrefresh: () => unknown;
		onshare: () => unknown;
		/** Offers to hide everything from this person. */
		person: PersonRef | null;
		/** Nothing is loaded for a hidden person, so there is nothing to refresh. */
		canRefresh?: boolean;
	}
	let { title, onrefresh, onshare, person, canRefresh = true }: Props = $props();
	let open = $state(false);
	/** A new sheet each time: one that is reopened while it still slides out stays inert. */
	let turn = $state(0);

	function show() {
		turn++;
		open = true;
	}
	const then = (run: () => unknown) => () => {
		open = false;
		void run();
	};
</script>

<IconButton name="more" label="More actions" aria-haspopup="dialog" onclick={show} />
{#key turn}
	<Sheet {open} {title} onclose={() => (open = false)}>
		{#if canRefresh}<Row title="Refresh" icon="refresh" onclick={then(onrefresh)} />{/if}
		<Row title="Share link" icon="share" onclick={then(onshare)} />
		{#if person}
			<Row title="Hide everything from {person.name || person.username}" icon="block" onclick={then(() => hideEverything(person))} />
		{/if}
	</Sheet>
{/key}
