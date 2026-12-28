<script lang="ts">
	import { t } from '../i18n/index.svelte.ts';
	import { topicTitle } from '../data/topics.ts';
	import { ART } from './art.ts';
	import { fitWords } from './fit-words.ts';
	import Icon from './Icon.svelte';
	import Print from './Print.svelte';

	interface Props {
		/** The English name of one of the topics that come with the app. */
		name: string;
		/** Whether it is followed, or will be. Left out where a tap does something else. */
		chosen?: boolean;
		onclick: (e: MouseEvent) => void;
	}
	let { name, chosen, onclick }: Props = $props();
</script>

<button type="button" aria-pressed={chosen} aria-label={chosen === undefined ? undefined : t('follow.start', { name: topicTitle(name) })} {onclick}>
	<span class="art">
		<Print art={ART[name]} />
		{#if chosen !== undefined}<span class={['badge', { chosen }]}><Icon name={chosen ? 'check' : 'plus'} size={18} /></span>{/if}
	</span>
	<span class="name type-small" {@attach fitWords(topicTitle(name))}>{topicTitle(name)}</span>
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
		position: relative;
		display: grid;
		aspect-ratio: 1;
	}
	.badge {
		position: absolute;
		top: 6px;
		inset-inline-end: 6px;
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border-radius: 50%;
		background: var(--raised);
		color: var(--ink);
	}
	.chosen {
		background: var(--accent);
		color: var(--on-accent);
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
