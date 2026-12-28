// Which screens lie behind the one that is shown. Home, Search and Library each keep a stack of their own, while the
// browser has a single row of history slots. This file only does the bookkeeping; moves.ts drives the browser.
import type { Place } from '../ui/index.ts';

export interface Screen {
	/** Stays the same for as long as the screen can be returned to. */
	id: string;
	url: string;
	/** Key of the history slot that shows it. The slot may be gone by now. */
	slot: string | null;
	state: App.PageState;
	scroll: number;
}
/** Where a move ends: the stack of `place` keeps `depth` screens and the last of them is shown. */
export interface Step {
	place: Place;
	depth: number;
	screen: Screen;
	/** The screens below it, when they are not in the stack any more. */
	below?: Screen[];
}

export const ROOTS: Record<Place, string> = { home: '/', search: '/search', library: '/library' };
const PLACES = Object.keys(ROOTS) as Place[];

const pathOf = (url: string) => url.replace(/[?#].*$/, '');

/** The place this address is the first screen of. */
export const rootOf = (url: string): Place | null => PLACES.find((p) => ROOTS[p] === pathOf(url)) ?? null;

/** The place an address belongs to when the app starts there. */
export function placeOf(url: string): Place {
	const path = pathOf(url);
	return path.startsWith('/search') ? 'search' : path.startsWith('/library') || path === '/import' ? 'library' : 'home';
}

/** Screens that show the bar at the bottom. */
export const hasBar = (path: string) =>
	rootOf(path) !== null || path === '/search/results' || /^\/(?:board|person|pin|library)\//.test(path);

/** Screens a picture, a board or a person is opened from: first screens, results and what is in the library. */
const isList = (url: string) => rootOf(url) !== null || /^\/(?:search\/results$|library\/)/.test(pathOf(url));

let count = 0;
const screen = (url: string, slot: string | null): Screen => ({ id: `screen-${++count}`, url, slot, state: {}, scroll: 0 });

export class Trail {
	#active = $state<Place>('home');
	#stacks = $state.raw<Record<Place, Screen[]>>({ home: [], search: [], library: [] });
	#planned: Step | null = null;
	/** What the last tap on the active place left, for as long as nothing else was done. */
	#left = $state.raw<Screen[]>([]);
	#leaving: Screen[] = [];

	constructor(url: string, slot: string) {
		this.#active = placeOf(url);
		const root = ROOTS[this.#active];
		const below = rootOf(url) || url.startsWith('/welcome') ? [] : [screen(root, null)];
		this.#stacks = { home: [], search: [], library: [], [this.#active]: [...below, screen(url, slot)] };
	}

	get active() {
		return this.#active;
	}
	get current(): Screen {
		const stack = this.#stacks[this.#active];
		return stack[stack.length - 1];
	}
	get depth() {
		return this.#stacks[this.#active].length;
	}
	/** False on the first screen of Home, where Back leaves the app. */
	get canGoBack() {
		return this.depth > 1 || this.#left.length > 0 || this.#active !== 'home';
	}

	/** The last screen of a place, or its first one. */
	last(place: Place): Step {
		return this.at(place, Math.max(1, this.#stacks[place].length));
	}
	at(place: Place, depth: number): Step {
		return { place, depth, screen: this.#stacks[place][depth - 1] ?? screen(ROOTS[place], null) };
	}
	/** Where a tap on the active place leads: to the list everything here was opened from, then to the first screen. */
	get list(): Step {
		const at = this.#stacks[this.#active].findLastIndex((s) => isList(s.url)) + 1;
		return this.at(this.#active, at > 0 && at < this.depth ? at : 1);
	}
	/** The screens above that one. */
	above(step: Step): Screen[] {
		return this.#stacks[step.place].slice(step.depth);
	}
	/** What the next arrival leaves, so that Back can return to it, once. */
	leave(screens: Screen[]) {
		this.#leaving = screens;
	}
	/** Somewhere else now: what the move before this one left is out of reach. */
	#settle(slot: string) {
		this.#left = this.#leaving.map((s) => (s.slot === slot ? { ...s, slot: null } : s));
		this.#leaving = [];
	}

	/** Back takes a tap on the active place back. Otherwise it goes down the stack, then to where Home was left. */
	get before(): Step | null {
		if (this.#left.length > 0) {
			const all = [...this.#stacks[this.#active], ...this.#left];
			return { place: this.#active, depth: all.length, screen: all[all.length - 1], below: all.slice(0, -1) };
		}
		if (this.depth > 1) return this.at(this.#active, this.depth - 1);
		return this.#active === 'home' ? null : this.last('home');
	}

	/** What cannot be read any more once the next screen is there. */
	keep(scroll: number, state: App.PageState) {
		const now = this.current;
		this.#put(this.#active, [...this.#stacks[this.#active].slice(0, -1), { ...now, scroll, state }]);
	}

	/** The next push or replace with this address is the given step and not a new screen. */
	plan(step: Step | null) {
		this.#planned = step;
	}

	pushed(url: string, slot: string) {
		if (this.#arrived(url, slot)) return;
		const place = rootOf(url);
		if (place) this.#root(place, url, slot);
		else this.#put(this.#active, [...this.#stacks[this.#active], screen(url, slot)]);
	}

	replaced(url: string, slot: string) {
		if (this.#arrived(url, slot)) return;
		const place = rootOf(url);
		const rest = this.#stacks[this.#active].slice(0, -1);
		if (place && place !== this.#active) {
			this.#put(this.#active, rest);
			this.#root(place, url, slot);
		} else if (place) this.#root(place, url, slot);
		else this.#put(this.#active, [...rest, { ...this.current, url, slot }]);
	}

	/** The browser went to a slot that exists already. */
	returned(url: string, slot: string) {
		this.#planned = null;
		const left = this.#left;
		this.#settle(slot);
		const at = left.findIndex((s) => s.slot === slot);
		if (at >= 0) return this.#put(this.#active, [...this.#stacks[this.#active], ...left.slice(0, at + 1)]);
		for (const place of [this.#active, ...PLACES]) {
			const at = this.#stacks[place].findIndex((s) => s.slot === slot);
			if (at < 0) continue;
			this.#put(place, this.#stacks[place].slice(0, at + 1));
			this.#active = place;
			return;
		}
		this.pushed(url, slot);
	}

	#arrived(url: string, slot: string): boolean {
		const step = this.#planned;
		this.#planned = null;
		this.#settle(slot);
		if (!step || step.screen.url !== url) return false;
		this.#free(slot);
		this.#put(step.place, [...(step.below ?? this.#stacks[step.place].slice(0, step.depth - 1)), { ...step.screen, slot }]);
		this.#active = step.place;
		return true;
	}

	/** A place has one first screen. Its id stays, so it comes back as it was left. */
	#root(place: Place, url: string, slot: string) {
		this.#free(slot);
		const known = this.#stacks[place][0];
		this.#put(place, [known && rootOf(known.url) === place ? { ...known, url, slot } : screen(url, slot)]);
		this.#active = place;
	}

	/** The slot now shows something else than the screen that had it. */
	#free(slot: string) {
		for (const place of PLACES) {
			if (!this.#stacks[place].some((s) => s.slot === slot)) continue;
			this.#put(place, this.#stacks[place].map((s) => (s.slot === slot ? { ...s, slot: null } : s)));
		}
	}

	#put(place: Place, stack: Screen[]) {
		this.#stacks = { ...this.#stacks, [place]: stack };
	}
}
