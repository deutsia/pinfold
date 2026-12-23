import { mount } from 'svelte';

/** Puts the page for trying out the UI kit in the place of the app. It reads its options from the address. */
export async function openKit(): Promise<void> {
	// Loaded this way its styles come along.
	const { default: Kit } = await import('./Kit.svelte');
	for (const e of document.body.children) if (e instanceof HTMLElement) e.style.display = 'none';
	const target = document.createElement('div');
	document.body.append(target);
	mount(Kit, { target });
}
