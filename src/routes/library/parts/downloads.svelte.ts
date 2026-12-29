// The download of several pictures that is going on. "Try again" can start it after its collection was left, so it is kept
// here: any collection shows it and can stop it, and without one a message does.
import { onDestroy } from 'svelte';
import { t } from '$lib/i18n/index.svelte.ts';
import { app } from '$lib/app/app.svelte.ts';
import type { Pin } from '$lib/api/types.ts';
import { toast } from '$lib/ui/index.ts';
import { downloadAll } from './jobs.ts';

export interface Job { done: number; total: number }

let job = $state.raw<Job | null>(null);
let stopped = false;
let ended: Promise<unknown> = Promise.resolve();
/** The collection it was started on, and that is still open. It ends with that one. */
let owner: object | null = null;
/** The open collections, which show how far it is. */
let screens = $state.raw<readonly object[]>([]);

const stop = () => void (stopped = true);

function say() {
	const text = () => (job ? t('job.downloading', { number: Math.min(job.done + 1, job.total), total: job.total }) : '');
	toast(text(), { label: t('all.stop'), run: stop, offer: true }, { stays: true, still: () => job !== null && screens.length === 0 && { text: text() } });
}

async function run(pins: Pin[], screen: object, after: (left: Pin[]) => void): Promise<void> {
	// It ends when an instance is turned on or off, so that nothing goes the other way without a tap.
	const epoch = app.route?.epoch;
	// "Try again" while others are being downloaded: these come next.
	while (job) await ended;
	stopped = false;
	job = { done: 0, total: pins.length };
	owner = screens.includes(screen) ? screen : null;
	if (screens.length === 0) say();
	const step = (done: number) => {
		if (app.route?.epoch !== epoch) stop();
		if (!stopped) job = { done, total: pins.length };
		return !stopped;
	};
	const all = downloadAll(pins, step, (left) => run(left, screen, after)).finally(() => (job = owner = null));
	ended = all.catch(() => {});
	after(await all);
}

/** Call it once while a collection is created. `after` gets what was wanted and what is not there. */
export function downloads(after: (wanted: Pin[], left: Pin[]) => void) {
	const me = {};
	screens = [...screens, me];
	onDestroy(() => {
		screens = screens.filter((s) => s !== me);
		if (owner === me) stop();
		else if (job && screens.length === 0) say();
	});
	return {
		get job() {
			return job;
		},
		start(pins: Pin[]) {
			if (!job) void run(pins, me, (left) => after(pins, left));
		},
		stop,
		/** Only what was started here. */
		stopOwn() {
			if (owner === me) stop();
		}
	};
}
