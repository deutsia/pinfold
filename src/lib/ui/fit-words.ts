import type { Attachment } from 'svelte/attachments';

/** How small a title may get: a part of its size, and pixels. Below that a word breaks after all. */
const SMALLEST = 0.45;
const SMALLEST_PX = 14;

/**
 * All of them at once, and never a change between two measurements: each of those would lay out the whole page again, and
 * a library can have hundreds of titles.
 */
function fit(nodes: Iterable<HTMLElement>) {
	const all = [...nodes];
	for (const { style } of all) {
		style.fontSize = '';
		style.overflowWrap = 'normal';
		style.hyphens = 'manual';
	}
	const measured = all.map((node) => {
		const { paddingInlineStart, paddingInlineEnd, fontSize } = getComputedStyle(node);
		const size = parseFloat(fontSize);
		return {
			node, size,
			padding: parseFloat(paddingInlineStart) + parseFloat(paddingInlineEnd),
			least: Math.min(size, Math.max(size * SMALLEST, SMALLEST_PX))
		};
	});
	const tooWide = ({ node, padding }: (typeof measured)[number]) => node.scrollWidth > node.clientWidth && node.clientWidth > padding;
	let wide = measured.filter(tooWide);
	// More than once, because the letters of small text are a little wider.
	for (let left = wide; (left = left.filter((m) => m.size > m.least && tooWide(m))).length > 0; ) {
		for (const m of left) m.size = Math.max(m.least, m.size * 0.99 * ((m.node.clientWidth - m.padding) / (m.node.scrollWidth - m.padding)));
		for (const m of left) m.node.style.fontSize = `${m.size}px`;
	}
	wide = wide.filter(tooWide);
	for (const { node } of wide) node.style.hyphens = '';
	for (const { style } of all) style.overflowWrap = '';
}

const shown = new Set<HTMLElement>();
let sizes: ResizeObserver | undefined;

function start(): ResizeObserver {
	// Letters that arrive later have other widths.
	document.fonts?.addEventListener('loadingdone', () => fit(shown));
	return new ResizeObserver((changed) => fit(changed.map((c) => c.target as HTMLElement)));
}

/** Makes a title smaller when its longest word has no room, so that no word is broken in the middle. */
export function fitWords(text: string): Attachment<HTMLElement> {
	return (node) => {
		// Naming the text here runs this again when it changes.
		if (text === '' || typeof ResizeObserver === 'undefined') return;
		const observer = (sizes ??= start());
		shown.add(node);
		observer.observe(node);
		return () => {
			shown.delete(node);
			observer.unobserve(node);
		};
	};
}
