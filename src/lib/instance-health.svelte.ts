// Whether the instance that is on answers. Everything here is learned from what was asked for anyway: the last search
// and the last pictures. Nothing is ever sent to find out.
import type { ApiError, FailureKind } from './api/types.ts';

/** Pictures come after 1 to 4 seconds, and one in nine fails once. So only pictures that failed on every try count, and only several of them. */
const MANY = 3;
export const SLOW_MS = 8000;
/** What is on the phone already is there sooner than this, and says nothing about the instance. */
const FROM_PHONE_MS = 100;

/** The instance is the reason. With the others nobody asked it, or the phone has no connection. */
const ITS_FAULT = new Set<FailureKind>(['route-down', 'refused', 'unreadable', 'timeout']);

let searchError = $state.raw<ApiError | null>(null);
let worked = $state(false);
/** Pictures given up since the last one that came, on screens that say where pictures come from. A picture that is gone counts once. */
let lost = $state.raw<ReadonlySet<string>>(new Set());
let slow = $state(false);
/** On the screen and given up. Each entry tries again. */
let stuck = $state.raw<ReadonlySet<() => void>>(new Set());
/** On their way, and since when. */
const under = new Set<{ since: number }>();
let underWay = $state(0);
/** Screens with the line that says where pictures come from. */
let lines = $state(0);
let lastSearch = -Infinity;
let lastFailure = -Infinity;
let lastPicture = -Infinity;
/** One has come since pictures were last asked for. */
let some = false;
let timer: ReturnType<typeof setInterval> | undefined;

/** A check by hand found that no picture comes. */
let unsent = $state(false);
/** All of them were asked for again. Until one comes, what was said stays. */
let trying = $state(false);
const noPictures = $derived(unsent || lost.size >= MANY);
const failing = $derived(lines > 0 && noPictures && (stuck.size > 0 || (trying && underWay > 0)));

function look() {
	const now = performance.now();
	if (now - lastPicture < SLOW_MS) return;
	let late = 0;
	for (const p of under) if (now - p.since >= SLOW_MS) late++;
	// One straggler among many that came is no slow instance.
	slow = late >= (some ? MANY : 1);
}

export const health = {
	/** Null until something was asked for. */
	get answers(): boolean | null {
		return searchError || noPictures ? false : worked ? true : null;
	},
	/** Why the last search failed, or null. */
	get searchError() {
		return searchError;
	},
	/** The last pictures that were asked for did not come. */
	get noPictures() {
		return noPictures;
	},
	/** The same, as long as the screen shows it. Then one line says it for all of them. */
	get failing() {
		return failing;
	},
	/** Pictures are on their way, but none has come for 8 seconds. */
	get slow() {
		return slow;
	},
	/** Nothing on the screen is given up at the moment. */
	get busy() {
		return stuck.size === 0;
	},

	/** A search failed less than `ms` ago, and none was answered since. */
	failedWithin: (ms: number) => performance.now() - lastFailure < ms,
	/** Call it when a search starts. The result takes how it ended: null, or why it failed. */
	searching(): (error: ApiError | null) => void {
		const start = performance.now();
		return (error) => {
			if (!error) {
				lastSearch = performance.now();
				lastFailure = -Infinity;
				searchError = null;
				worked = true;
				return;
			}
			if (!ITS_FAULT.has(error.kind)) return;
			lastFailure = performance.now();
			// Another one that was answered meanwhile says more than one that was not.
			if (lastSearch < start) searchError = error;
		};
	},

	/** The user had it checked with a search and with pictures. Takes why that failed, or null. */
	checked(error: ApiError | null, pictures: boolean) {
		health.searching()(error);
		if (error) return;
		if (pictures) health.came(Infinity, true);
		else unsent = true;
	},

	/** Call it when a picture is wanted. The result ends that, whether it came or not. */
	loading(): () => void {
		const mine = { since: performance.now() };
		if (under.size === 0) {
			some = false;
			timer = setInterval(look, 1000);
		}
		under.add(mine);
		underWay = under.size;
		return () => {
			if (!under.delete(mine)) return;
			underWay = under.size;
			if (under.size > 0) return;
			clearInterval(timer);
			slow = trying = false;
		};
	},
	/** A picture came. `failedBefore`: it cannot have been on the phone. */
	came(ms: number, failedBefore: boolean) {
		some = true;
		if (ms < FROM_PHONE_MS && !failedBefore) return;
		lastPicture = performance.now();
		lost = new Set();
		slow = trying = unsent = false;
		worked = true;
	},
	/** Every try for this picture failed. The result takes it off the screen again. */
	gaveUp(address: string, retry: () => void): () => void {
		if (lines > 0 && navigator.onLine !== false) lost = new Set(lost).add(address);
		stuck = new Set(stuck).add(retry);
		return () => {
			const left = new Set(stuck);
			left.delete(retry);
			stuck = left;
		};
	},
	/** Tries all pictures again that were given up. */
	retryPictures() {
		trying = true;
		for (const retry of [...stuck]) retry();
	},

	/** For a screen that says it for all its pictures. */
	line(): () => void {
		lines++;
		return () => void lines--;
	},
	/** Another instance, or none. */
	forget() {
		searchError = null;
		worked = slow = trying = unsent = false;
		lost = new Set();
		lastSearch = lastFailure = lastPicture = -Infinity;
	}
};
