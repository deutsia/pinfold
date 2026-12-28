import { mount } from 'svelte';
import type { Pin } from '../api/types.ts';
import { ABOVE_LAYERS } from './layer.ts';
import Toast from './Toast.svelte';

export interface ToastAction {
	label: string;
	run: () => unknown;
	/** Only an offer. Without this the message waits for an answer: it takes something back, or tries it again. */
	offer?: boolean;
}
export interface Details {
	/** A smaller second line. */
	sub?: string;
	/** What it is about. The first two are shown. */
	pins?: Pin[];
}
export interface Message extends Details { id: number; text: string; action: ToastAction | null }

/** A message this young came with the move itself, such as "Deleted" on the way back to the list. */
const YOUNG_MS = 700;
/** After its time a message that waits for an answer goes once this part of a screen was scrolled. */
const FAR = 0.8;

let current = $state.raw<Message | null>(null);
/** Waits for an answer, and comes back when the short message in front of it is gone. */
let behind: Message | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let nextId = 1;
let since = 0;
/** Where the page was when the time was over. */
let overAt: number | null = null;
let host: HTMLElement | null = null;

const waits = (m: Message | null) => !!m?.action && !m.action.offer;

function show(message: Message | null) {
	clearTimeout(timer);
	overAt = null;
	current = message;
	since = performance.now();
	if (waits(message)) timer = setTimeout(() => (overAt = scrollY), 10_000);
	else if (message) timer = setTimeout(messages.dismiss, 5_000);
}

export const messages = {
	get current() {
		return current;
	},
	/** The one that waits for an answer, also while a short message stands in front of it. */
	get waiting() {
		return waits(current) ? current : behind;
	},
	dismiss() {
		const next = behind;
		behind = null;
		show(next);
	},
	/** The user went on to something else. What can be taken back can still be taken back for its time. */
	pass() {
		if (!current) return;
		if (waits(current) ? overAt !== null : performance.now() - since > YOUNG_MS) messages.dismiss();
	},
	scrolled() {
		if (overAt !== null && Math.abs(scrollY - overAt) > innerHeight * FAR) messages.dismiss();
	}
};

/**
 * One message at a time, above the bottom bar. A short one stays 5 s. One that waits for an answer stays at least 10 s,
 * and then until the user goes on. The result is its number.
 */
export function toast(text: string, action?: ToastAction, details: Details = {}): number {
	if (!host?.isConnected) {
		host = document.createElement('div');
		host.setAttribute(ABOVE_LAYERS, '');
		document.body.append(host);
		mount(Toast, { target: host });
	}
	const message: Message = { ...details, id: nextId++, text, action: action ?? null };
	behind = waits(message) ? null : messages.waiting;
	show(message);
	return message.id;
}
