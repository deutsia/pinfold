import { mount } from 'svelte';
import { ABOVE_LAYERS } from './layer.ts';
import Toast from './Toast.svelte';

export interface ToastAction {
	label: string;
	run: () => unknown;
	/** Only an offer. Without this the action takes something back, and the message stays its whole time. */
	offer?: boolean;
}
export interface Message { id: number; text: string; action: ToastAction | null }

/** A message this young came with the move itself, such as "Deleted" on the way back to the list. */
const YOUNG_MS = 700;

let current = $state.raw<Message | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;
let nextId = 1;
let since = 0;
let host: HTMLElement | null = null;

export const messages = {
	get current() {
		return current;
	},
	dismiss() {
		clearTimeout(timer);
		current = null;
	},
	/** The user went on to something else. What can be taken back can still be taken back. */
	pass() {
		if (current && !undoes(current.action) && performance.now() - since > YOUNG_MS) messages.dismiss();
	}
};
const undoes = (action?: ToastAction | null) => !!action && !action.offer;

/** One message at a time, above the bottom bar: 5 s, or 10 s when it can take something back. */
export function toast(text: string, action?: ToastAction): void {
	if (!host?.isConnected) {
		host = document.createElement('div');
		host.setAttribute(ABOVE_LAYERS, '');
		document.body.append(host);
		mount(Toast, { target: host });
	}
	clearTimeout(timer);
	current = { id: nextId++, text, action: action ?? null };
	since = performance.now();
	timer = setTimeout(messages.dismiss, undoes(action) ? 10_000 : 5_000);
}
