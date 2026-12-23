import { mount } from 'svelte';
import { ABOVE_LAYERS } from './layer.ts';
import Toast from './Toast.svelte';

export interface ToastAction { label: string; run: () => unknown }
export interface Message { id: number; text: string; action: ToastAction | null }

let current = $state.raw<Message | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;
let nextId = 1;
let host: HTMLElement | null = null;

export const messages = {
	get current() {
		return current;
	},
	dismiss() {
		clearTimeout(timer);
		current = null;
	}
};

/** One message at a time, above the bottom bar: 5 s, or 10 s with an action. */
export function toast(text: string, action?: ToastAction): void {
	if (!host?.isConnected) {
		host = document.createElement('div');
		host.setAttribute(ABOVE_LAYERS, '');
		document.body.append(host);
		mount(Toast, { target: host });
	}
	clearTimeout(timer);
	current = { id: nextId++, text, action: action ?? null };
	timer = setTimeout(messages.dismiss, action ? 10_000 : 5_000);
}
