<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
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
		/** Only for boards: puts all of its pictures in a collection. */
		onsave?: () => void;
	}
	let { title, onrefresh, onshare, person, canRefresh = true, onsave }: Props = $props();
	let open = $state(false);
	const then = (run: () => unknown) => () => {
		open = false;
		void run();
	};
</script>

<IconButton name="more" label={t('all.moreActions')} aria-haspopup="dialog" onclick={() => (open = true)} />
<Sheet {open} {title} onclose={() => (open = false)}>
	{#if onsave}<Row title={t('board.saveAll')} icon="library" onclick={then(onsave)} />{/if}
	{#if canRefresh}<Row title={t('board.refresh')} icon="refresh" onclick={then(onrefresh)} />{/if}
	<Row title={t('board.shareLink')} icon="share" onclick={then(onshare)} />
	{#if person}
		<Row title={t('pin.hidePerson', { name: person.name || person.username })} icon="block" onclick={then(() => hideEverything(person))} />
	{/if}
</Sheet>
