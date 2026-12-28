import type { Attachment } from 'svelte/attachments';

/** How small a title may get: a part of its size, and pixels. Below that a word breaks after all. */
const SMALLEST = 0.45;
const SMALLEST_PX = 14;

/** Makes a title smaller when its longest word has no room, so that no word is broken in the middle. */
export function fitWords(text: string): Attachment<HTMLElement> {
	return (node) => {
		// Naming the text here runs this again when it changes.
		if (text === '' || typeof ResizeObserver === 'undefined') return;
		function fit() {
			const { style } = node;
			style.fontSize = '';
			style.overflowWrap = 'normal';
			style.hyphens = 'manual';
			const { paddingInlineStart, paddingInlineEnd, fontSize } = getComputedStyle(node);
			const padding = parseFloat(paddingInlineStart) + parseFloat(paddingInlineEnd);
			const least = Math.min(parseFloat(fontSize), Math.max(parseFloat(fontSize) * SMALLEST, SMALLEST_PX));
			const tooWide = () => node.scrollWidth > node.clientWidth && node.clientWidth > padding;
			// More than once, because the letters of small text are a little wider.
			for (let size = parseFloat(fontSize); size > least && tooWide(); ) {
				size = Math.max(least, size * 0.99 * ((node.clientWidth - padding) / (node.scrollWidth - padding)));
				style.fontSize = `${size}px`;
			}
			if (tooWide()) style.hyphens = '';
			style.overflowWrap = '';
		}
		let gone = false;
		const sizes = new ResizeObserver(fit);
		sizes.observe(node);
		void document.fonts?.ready.then(() => gone || fit());
		return () => {
			gone = true;
			sizes.disconnect();
		};
	};
}
