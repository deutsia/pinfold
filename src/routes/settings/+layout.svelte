<script lang="ts">
	import type { Snippet } from 'svelte';
	import './settings.css';

	let { children }: { children: Snippet } = $props();
</script>

{@render children()}
