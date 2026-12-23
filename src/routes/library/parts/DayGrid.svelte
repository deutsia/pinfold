<script lang="ts">
	import type { Pin } from '$lib/api/types.ts';
	import { fixedList } from '$lib/list/index.ts';
	import { PinGrid } from '$lib/ui/index.ts';

	let { name, pins, onmenu, onopen }: { name: string; pins: Pin[]; onmenu: (pin: Pin) => void; onopen: (pin: Pin) => void } = $props();
	const list = fixedList(() => pins);
</script>

<PinGrid {list} filtered={false} label={name} {onmenu} {onopen} />
