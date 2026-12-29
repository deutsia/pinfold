import { App } from '@capacitor/app';
import { tick, untrack } from 'svelte';
import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
import { navigating, page } from '$app/state';
import { changed } from '../ui/hero.svelte.ts';
import { messages, overlay, reducedMotion, type Place } from '../ui/index.ts';
import { ROOTS, Trail, type Step } from './trail.svelte.ts';

// The Navigation API is in every WebView the app accepts (111 and later) but not yet in TypeScript's types.
interface Slot { key: string; index: number }
interface Slots extends EventTarget { currentEntry: Slot; entries(): Slot[] }
const slots = () => (window as unknown as { navigation: Slots }).navigation;

const here = () => location.pathname + location.search;

let trail = $state.raw<Trail | null>(null);
let switching = false;
let queue: Promise<unknown> = Promise.resolve();
/** Moves that have not ended. */
let moves = 0;
/** The other place a tap in the bar leads to, for as long as that is the last move that was asked for. */
let heading: Place | null = null;

/**
 * Names the history entry that is being shown, for loadScreen, saveScreen and PinGrid's screenKey. Read it once while
 * the screen is created. It is the same again when the user comes back, also after a visit to another place.
 */
export const screenKey = (): string => trail?.current.id ?? here();

export const place = {
	get active(): Place {
		return trail?.active ?? 'home';
	},
	/** Something is behind this screen: Back does not leave the app. */
	get canGoBack() {
		return trail?.canGoBack ?? false;
	},
	/** The address of the screen behind this one, or nothing. */
	get behind() {
		return trail?.before?.screen.url ?? '';
	},
	/** The screenKey() of that screen. */
	get behindKey() {
		return trail?.before?.screen.id ?? null;
	},
	/** The bar at the bottom is taking the user to another place. */
	get switching() {
		return switching;
	}
};

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Resolves when the screen of that slot is there, or after a second when the browser does not move. */
async function travel(delta: number): Promise<void> {
	await new Promise<void>((done) => {
		const end = () => {
			clearTimeout(timer);
			slots().removeEventListener('currententrychange', end);
			done();
		};
		const timer = setTimeout(end, 1000);
		slots().addEventListener('currententrychange', end);
		history.go(delta);
	});
	for (let i = 0; i === 0 || (navigating.to && i < 100); i++) await pause(10);
}

/** The page may still be filling, so try again for a moment, but never against the user. */
async function restoreScroll(top: number) {
	let stopped = false;
	const stop = () => (stopped = true);
	const events = ['pointerdown', 'wheel', 'keydown'] as const;
	for (const e of events) addEventListener(e, stop, { once: true, passive: true });
	await tick();
	for (let i = 0; i < 20 && !stopped; i++) {
		scrollTo(0, top);
		if (Math.abs(scrollY - top) < 2) break;
		await new Promise(requestAnimationFrame);
	}
	for (const e of events) removeEventListener(e, stop);
}

/** Shows a screen the user has been to. Its own slot is best, because it still has everything. */
async function show(step: Step, replaceState: boolean) {
	const all = slots().entries();
	const at = step.screen.slot === null ? -1 : all.findIndex((s) => s.key === step.screen.slot);
	const delta = at - slots().currentEntry.index;
	if (at >= 0 && delta !== 0) {
		trail?.keep(scrollY, page.state);
		return travel(delta);
	}
	const { url, state, scroll } = step.screen;
	trail?.plan(step);
	try {
		await goto(url, { replaceState, state, noScroll: true });
		await restoreScroll(scroll);
	} finally {
		trail?.plan(null);
	}
}

/** One move after another, so that a fast second tap starts from where the first one ended. */
function inTurn(job: () => Promise<void>): Promise<void> {
	moves++;
	heading = null;
	const run = queue
		.then(changed)
		.then(job)
		.finally(() => {
			if (--moves === 0) heading = null;
		});
	queue = run.catch(() => {});
	return run;
}
const move = (find: (t: Trail) => { step: Step; replace: boolean } | null) =>
	inTurn(async () => {
		const next = trail && find(trail);
		if (next) await show(next.step, next.replace);
	});

let repeats = $state(0);
/** Runs `then` when openScreen() is asked for this screen while it is there already. Call it while the screen is created. */
export function whenAskedAgain(then: () => void): void {
	let seen = repeats;
	$effect(() => {
		if (repeats === seen) return;
		seen = repeats;
		untrack(then);
	});
}

/**
 * For moves that no tap on this screen started. SvelteKit drops a goto() that falls into a running move back. Sheets and
 * the viewer belong to what was there before, and the screen that is there already is not put on top of itself.
 */
export const openScreen = (path: string) =>
	inTurn(async () => {
		overlay.uncover();
		await changed();
		const { pathname, search } = new URL(path, location.href);
		if (pathname + search === here()) repeats++;
		else await goto(path);
	});

/** To the screen before this one, whatever is open on this one. */
export const leaveScreen = () =>
	move((t) => {
		const step = t.before;
		return step && { step, replace: true };
	});

/** Nobody has gone on from the screen with this screenKey(), or is on the way. */
const isStill = (key: string) => screenKey() === key && !navigating.to;
/** For work that ends after a while: leaves the screen it was started on, if that one is still shown. */
export const leaveIfStill = (key: string) => move((t) => (isStill(key) && t.before ? { step: t.before, replace: true } : null));
/** The same, with another screen in its place. */
export const replaceIfStill = (key: string, path: string) =>
	inTurn(async () => {
		if (isStill(key)) await goto(path, { replaceState: true });
	});

/** What the back button and the back gesture do: close the innermost layer, else leave the screen, else the app. */
export async function goBack(): Promise<void> {
	if (overlay.pop()) return;
	if (place.canGoBack) await leaveScreen();
	else await App.minimizeApp().catch(() => {});
}

/** A tap in the bar. The active place goes to its list, then to its first screen, then to the top; Search also takes the cursor. */
export function goToPlace(wanted: Place): Promise<void> {
	// Without waiting, because the keyboard only opens for the tap itself.
	if (moves === 0 && trail?.active === wanted && staysHere(trail)) return Promise.resolve(toTop(wanted));
	// The same place twice, before it is there.
	if (heading === wanted) return queue.then(() => {});
	const other = moves > 0 || trail?.active !== wanted;
	const run = inTurn(async () => {
		if (!trail) return;
		if (trail.active === wanted) return staysHere(trail) ? toTop(wanted) : toList(trail);
		switching = true;
		try {
			await show(trail.last(wanted), false);
		} finally {
			switching = false;
		}
	});
	if (other) heading = wanted;
	return run;
}

/** Far down in results the field is wanted first, not an empty search. */
const inResults = () => page.url.pathname === '/search/results' && scrollY > 0;
const staysHere = (t: Trail) => inResults() || t.depth === 1;

function toTop(active: Place) {
	const field = active === 'search' && !inResults() ? document.querySelector<HTMLInputElement>('main input') : null;
	scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
	field?.focus({ preventScroll: true });
}

async function toList(t: Trail) {
	t.keep(scrollY, page.state);
	const step = t.list;
	t.leave(t.above(step));
	await show(step, true);
	t.leave([]);
}

/** After the first run: Home, with nothing behind it. */
export const startAtHome = () => goto(ROOTS.home, { replaceState: true });

/** Call it once while the layout is created. `mayGo` can refuse an address. */
export function followMoves(mayGo: (path: string) => boolean): void {
	const t = (trail = new Trail(here(), slots().currentEntry.key));

	afterNavigate(() => messages.pass());
	beforeNavigate((nav) => {
		if (nav.to && !nav.willUnload && !mayGo(nav.to.url.pathname)) return nav.cancel();
		// When the browser goes back it has moved already; show() has kept what is needed then.
		if (nav.type !== 'popstate' && !nav.willUnload) t.keep(scrollY, page.state);
	});

	const listening = App.addListener('backButton', () => void goBack());

	$effect(() => {
		const onchange = (e: Event) => {
			const slot = slots().currentEntry.key;
			const how = (e as Event & { navigationType: string | null }).navigationType;
			if (how === 'push') t.pushed(here(), slot);
			else if (how === 'replace') t.replaced(here(), slot);
			else if (how === 'traverse') t.returned(here(), slot);
		};
		slots().addEventListener('currententrychange', onchange);
		// The arrow in the header calls history.back(). The slot before this one can belong to another place, or be gone
		// after 50 screens, so that call has to come here too. SvelteKit itself only uses history.go().
		history.back = () => void leaveScreen();
		return () => {
			slots().removeEventListener('currententrychange', onchange);
			Reflect.deleteProperty(history, 'back');
			void listening.then((l) => l.remove());
		};
	});
	$effect(() => {
		// Switched off where Back leaves the app, so that Android can show its own preview of that.
		const enabled = overlay.depth > 0 || t.canGoBack;
		void listening.then(() => App.toggleBackButtonHandler({ enabled })).catch(() => {});
	});
}
