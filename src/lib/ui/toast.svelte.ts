import { mount } from 'svelte';
import type { Pin } from '../api/types.ts';
import { ABOVE_LAYERS } from './layer.ts';
import Toast from './Toast.svelte';

export interface ToastAction {
	label: string;
	run: () => unknown;
	/** Only an offer. Without this the message waits for an answer: it takes something back, or tries it again. */
	offer?: boolean;
	/** Another way to get something done. An Undo that was there comes back after it. */
	retry?: boolean;
}
export interface Details {
	/** A smaller second line. */
	sub?: string;
	/** What it is about. The first two are shown. */
	pins?: Pin[];
	/** Something new was done. An Undo from before would seem to be about this, so it does not come back. */
	fresh?: boolean;
	/** Something is still going on. It stays until `still` is false, and comes back after others. See working(). */
	stays?: boolean;
	/** Asked whenever something changes: false once it is not true any more, or new words when it is only partly true. */
	still?: () => boolean | (Details & { text: string });
}
export interface Message extends Details { id: number; text: string; action: ToastAction | null }

/** A message this young came with the move itself, such as "Deleted" on the way back to the list. */
const YOUNG_MS = 700;
/** After its time a message that waits for an answer goes once this part of a screen was scrolled. */
const FAR = 0.8;

let current = $state.raw<Message | null>(null);
/** Behind the current one: what waits for an answer, at most one to try again and one Undo, and then what is still going on. */
let behind: Message[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let nextId = 1;
let since = 0;
/** Where the page was when the time was over. */
let overAt: number | null = null;
let host: HTMLElement | null = null;

const waits = (m: Message | null) => !!m?.action && !m.action.offer;

/** The message as it is true now, or null. */
function renewed(m: Message): Message | null {
	const now = m.still?.() ?? true;
	if (typeof now === 'boolean') return now ? m : null;
	return now.text === m.text ? m : { ...m, ...now };
}

function show(message: Message | null) {
	clearTimeout(timer);
	overAt = null;
	current = message;
	since = performance.now();
	if (message?.stays) return;
	if (waits(message)) timer = setTimeout(() => (overAt = scrollY), 10_000);
	else if (message) timer = setTimeout(messages.dismiss, message.action && message.sub ? 8_000 : 5_000);
}

export const messages = {
	get current() {
		return current;
	},
	/** Whether this one is there, also while another one stands in front of it. */
	holds: (id: number) => [current, ...behind].some((m) => m?.id === id),
	dismiss() {
		show(behind.shift() ?? null);
	},
	/** Takes away what is not true any more. Runs again when what the messages are about changes. */
	check() {
		behind = behind.map(renewed).filter((m) => m !== null);
		const now = current && renewed(current);
		if (now) current = now;
		else if (current) messages.dismiss();
	},
	/** The user went on to something else. What can be taken back can still be taken back for its time. */
	pass() {
		if (!current || current.stays) return;
		if (waits(current) ? overAt !== null : performance.now() - since > YOUNG_MS) messages.dismiss();
	},
	scrolled() {
		if (overAt !== null && Math.abs(scrollY - overAt) > innerHeight * FAR) messages.dismiss();
	}
};

/**
 * One message at a time, above the bottom bar. A short one stays 5 s, or 8 s with a second line and a button. One that
 * waits for an answer stays at least 10 s, and then until the user goes on. The result is its number.
 */
export function toast(text: string, action?: ToastAction, details: Details = {}): number {
	if (!host?.isConnected) {
		host = document.createElement('div');
		host.setAttribute(ABOVE_LAYERS, '');
		document.body.append(host);
		mount(Toast, { target: host });
	}
	const message: Message = { ...details, id: nextId++, text, action: action ?? null };
	const before = [current, ...behind].filter((m) => m !== null);
	const waiting = before.filter(waits);
	if (details.fresh) behind = waiting.filter((m) => m.action?.retry);
	else if (!waits(message)) behind = [...waiting];
	else behind = action?.retry ? waiting.filter((m) => !m.action?.retry) : [];
	behind.push(...before.filter((m) => m.stays));
	show(message);
	return message.id;
}

/** Says what is being done, for as long as it takes. Call the result when it is over, then say how it went. */
export function working(text: string): () => void {
	let busy = true;
	toast(text, undefined, { stays: true, still: () => busy });
	return () => {
		busy = false;
		messages.check();
	};
}
