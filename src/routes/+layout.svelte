<script lang="ts">
	import '../app.css';
	import '$lib/native/index.ts';

	let { children } = $props();
</script>

{@render children()}
