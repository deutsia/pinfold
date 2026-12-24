<script lang="ts">
	import { topicTitle } from '../data/topics.ts';
	import { ART } from './art.ts';
	import Print from './Print.svelte';

	interface Props {
		/** The English name of one of the topics that come with the app. */
		name: string;
		/** Left out where a tap does something else than choosing. */
		chosen?: boolean;
		onclick: () => void;
	}
	let { name, chosen, onclick }: Props = $props();
</script>

<button type="button" aria-pressed={chosen} {onclick}>
	<span class="art"><Print art={ART[name]} folded={chosen} check /></span>
	<span class="name type-small">{topicTitle(name)}</span>
</button>

<style>
	button {
		width: 100%;
		height: 100%;
		display: flex;
		flex-direction: column;
		text-align: start;
		border-radius: 6px;
		cursor: pointer;
	}
	.art {
		display: grid;
		aspect-ratio: 1;
		--fold: 34px;
	}
	button:active .art {
		opacity: 0.85;
	}
	.name {
		display: block;
		min-width: 0;
		padding-block: 6px 4px;
		hyphens: auto;
	}
	[aria-pressed='true'] .name {
		font-weight: 650;
	}
</style>
