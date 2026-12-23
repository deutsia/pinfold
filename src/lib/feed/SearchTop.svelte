<script lang="ts">
	import { Field, IconButton } from '../ui/index.ts';
	import { useSearchField } from './search-field.ts';

	interface Props {
		text: string;
		onsubmit: (text: string) => void;
		oninput?: () => void;
		onback?: () => void;
	}
	let { text = $bindable(), onsubmit, oninput, onback }: Props = $props();
	let input = $state<HTMLInputElement>();

	$effect(() => {
		if (input) return useSearchField(input);
	});
</script>

<div class={['top', { back: onback }]} role="search">
	{#if onback}<IconButton name="back" label="Go back" onclick={onback} />{/if}
	<div class="field">
		<Field
			type="search"
			label="Search pictures or paste a link"
			placeholder="Search"
			bind:value={text}
			bind:input
			{oninput}
			onclear={oninput}
			onsubmit={(q) => {
				input?.blur();
				onsubmit(q);
			}}
		/>
	</div>
</div>

<style>
	.top {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: calc(8px + var(--safe-top)) calc(16px + var(--safe-right)) 0 calc(16px + var(--safe-left));
	}
	.back {
		padding-inline-start: calc(4px + var(--safe-left));
	}
	.field {
		flex: 1;
		min-width: 0;
	}
</style>
