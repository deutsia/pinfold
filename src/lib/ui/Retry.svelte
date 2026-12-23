<script lang="ts">
	let { onclick, label = 'Tap to retry' }: { onclick: () => void; label?: string } = $props();
</script>

<button type="button" {onclick} aria-label="{label}: picture did not load"><span class="type-tiny">{label}</span></button>

<style>
	button {
		position: absolute;
		inset: 0;
		margin: auto;
		width: max-content;
		max-width: 100%;
		min-width: 48px;
		height: max-content;
		min-height: 48px;
		display: grid;
		place-items: center;
		padding: 4px;
		cursor: pointer;
	}
	span {
		padding: 6px 10px;
		border-radius: 6px;
		background: var(--raised);
		color: var(--ink);
	}
	button:active span {
		background: var(--sunk);
	}
</style>
