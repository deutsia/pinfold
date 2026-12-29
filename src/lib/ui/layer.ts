import { overlay } from './overlay.svelte.ts';

/** Marks an element under <body> that stays usable while a layer is open, such as the message area. */
export const ABOVE_LAYERS = 'data-above-layers';

/** Nothing has the focus, or a layer that is closing still does. */
export const focusIsLost = () => document.activeElement === document.body || !!document.activeElement?.closest('[inert]');

const open: HTMLElement[] = [];
const madeInert = new Set<Element>();

function sync() {
	const top = open[open.length - 1];
	for (const el of madeInert) el.removeAttribute('inert');
	madeInert.clear();
	document.documentElement.style.overflow = top ? 'hidden' : '';
	if (!top) return;
	for (const el of document.body.children) {
		if (el === top || el.hasAttribute(ABOVE_LAYERS) || el.hasAttribute('inert') || el.tagName === 'SCRIPT') continue;
		el.setAttribute('inert', '');
		madeInert.add(el);
	}
}

/**
 * Turns `node` into a modal layer: moves it under <body>, makes the rest inert, stops page scrolling, takes the focus,
 * and gives the focus back at the end. The result ends it; call it as soon as the layer starts to close.
 */
export function openLayer(node: HTMLElement, close: () => void): () => void {
	const before = document.activeElement;
	// Opened again while it was still sliding out.
	node.removeAttribute('inert');
	document.body.append(node);
	const release = overlay.push(close, true);
	open.push(node);
	sync();
	(node.querySelector<HTMLElement>('[data-autofocus]') ?? node).focus({ preventScroll: true });

	const onkeydown = (e: KeyboardEvent) => {
		if (e.key !== 'Escape' || open[open.length - 1] !== node) return;
		e.stopPropagation();
		close();
	};
	node.addEventListener('keydown', onkeydown);

	let ended = false;
	return () => {
		if (ended) return;
		ended = true;
		node.removeEventListener('keydown', onkeydown);
		node.setAttribute('inert', '');
		open.splice(open.indexOf(node), 1);
		release();
		sync();
		if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
	};
}
