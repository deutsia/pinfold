// Whether the instance that is on answers. Everything here is learned from what was asked for anyway: the last search
// and the last pictures. Nothing is ever sent to find out.
import { untrack } from 'svelte';
import type { ApiError, FailureKind } from './api/types.ts';

/** Pictures come after 1 to 4 seconds, and one in nine fails once. So only pictures that failed on every try count, and only several of them. */
const MANY = 3;
export const SLOW_MS = 8000;
const TOO_MANY = 429;

/** The instance is the reason. With the others nobody asked it, or the phone has no connection. */
const ITS_FAULT = new Set<FailureKind>(['route-down', 'refused', 'unreadable', 'timeout']);

let searchError = $state.raw<ApiError | null>(null);
let worked = $state(false);
/** Pictures given up since the last one that the instance sent. A picture that is gone counts once. */
let lost = $state.raw<ReadonlySet<string>>(new Set());
/** Given up while the instance sent others, so the reason is the picture. */
const broken = new Set<string>();
let slow = $state(false);
/** The same, but it stays when the screen is left, until a picture comes. */
let late = $state(false);
/** On the screen and given up. Each entry tries again. */
let stuck = $state.raw<ReadonlySet<() => void>>(new Set());
/** On their way, and since when. */
const under = new Set<{ since: number }>();
let underWay = $state(0);
/** Screens with pictures that only the instance can send. In the Library many are gone from Pinterest, which says nothing. */
let watching = 0;
/** Screens with the line that says where pictures come from. */
let lines = $state(0);
/** Such a screen says that they don't load. While it is scrolled, failed boxes come and go, but this stays. */
let said = $state(false);
let lastSearch = -Infinity;
let lastFailure = -Infinity;
let lastPicture = -Infinity;
/** Until then the instance is left alone, unless the user asks for something. */
let restUntil = -Infinity;
let tooMany = $state(false);
let rest: ReturnType<typeof setTimeout> | undefined;
/** One has come since pictures were last asked for. */
let some = false;
let timer: ReturnType<typeof setInterval> | undefined;

/** A check by hand found that no picture comes. */
let unsent = $state(false);
const noPictures = $derived(unsent || lost.size >= MANY);
const failing = $derived(lines > 0 && noPictures && said);

function look() {
	const now = performance.now();
	if (now - lastPicture < SLOW_MS) return;
	let waits = 0;
	for (const p of under) if (now - p.since >= SLOW_MS) waits++;
	// One straggler among many that came is no slow instance.
	slow = waits >= (some ? MANY : 1);
	if (slow) late = true;
}

/** `ms`: how long the instance is left alone. */
function pause(ms: number, many: boolean) {
	clearTimeout(rest);
	restUntil = performance.now() + ms;
	tooMany = many && ms > 0;
	if (tooMany) rest = setTimeout(() => (tooMany = false), ms);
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
	/** They were slow the last time, also after that screen was left. */
	get late() {
		return late;
	},
	/** All that was given up on the screen is being tried again. */
	get busy() {
		return stuck.size === 0 && underWay > 0;
	},
	/** The instance said that it gets too many requests, and a minute has not passed. */
	get tooMany() {
		return tooMany;
	},
	/** For how long the instance is still left alone after an error. */
	restMs: () => Math.max(0, restUntil - performance.now()),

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
				pause(0, false);
				return;
			}
			if (!ITS_FAULT.has(error.kind)) return;
			lastFailure = performance.now();
			// Another one that was answered meanwhile says more than one that was not.
			if (lastSearch >= start) return;
			searchError = error;
			pause(error.retryAfterMs, error.status === TOO_MANY);
		};
	},

	/** The user had it checked with a search and with pictures. Takes why that failed, or null. */
	checked(error: ApiError | null, pictures: boolean) {
		health.searching()(error);
		if (error) return;
		if (pictures) health.came();
		else unsent = said = true;
	},

	/** Call it when a picture is wanted. The result ends that and takes whether it came, from wherever. */
	loading(): (came: boolean) => void {
		const mine = { since: performance.now() };
		if (under.size === 0) {
			some = false;
			timer = setInterval(look, 1000);
		}
		under.add(mine);
		underWay = under.size;
		return (came) => {
			if (!under.delete(mine)) return;
			if (came) some = true;
			underWay = under.size;
			if (under.size > 0) return;
			clearInterval(timer);
			slow = false;
		};
	},
	/** The instance sent a picture. The router says so, because a copy on the phone looks the same. */
	came() {
		lastPicture = performance.now();
		lost = new Set();
		slow = late = unsent = said = false;
		worked = true;
	},
	/** Every try for this picture failed. `since`: when it was first wanted. The result takes it off the screen again. */
	gaveUp(address: string, since: number, retry: () => void): () => void {
		if (watching > 0 && navigator.onLine !== false) {
			if (lastPicture >= since) broken.add(address);
			else if (!broken.has(address)) lost = new Set(lost).add(address);
		}
		if (untrack(() => noPictures)) said = true;
		stuck = new Set(stuck).add(retry);
		return () => {
			const left = new Set(stuck);
			left.delete(retry);
			stuck = left;
		};
	},
	/** Tries all pictures again that were given up. */
	retryPictures() {
		for (const retry of [...stuck]) retry();
	},

	/** For a screen that says it for all its pictures. */
	line(): () => void {
		lines++;
		said = false;
		const stop = health.watch();
		return () => {
			lines--;
			stop();
		};
	},
	/** For a screen where pictures that don't come tell something about the instance. */
	watch(): () => void {
		watching++;
		return () => void watching--;
	},
	/** Another instance, or none. */
	forget() {
		searchError = null;
		worked = slow = late = unsent = said = false;
		lost = new Set();
		broken.clear();
		pause(0, false);
		lastSearch = lastFailure = lastPicture = -Infinity;
	}
};
