import type { ApiError, Pin } from '../api/index.ts';
import * as cache from '../data/feed-cache.ts';
import { follows } from '../data/follows.svelte.ts';
import { settings } from '../data/settings.svelte.ts';
import { allowPin, leftOut, loadScreen, pagedList, type FullPagedList } from '../list/index.ts';
import { blend, FIRST_ROUND, fromTheStart, type Round } from './blend.ts';
import { nextPages, setPages, setSources } from './places.ts';
import { exploreSources, keysOfPin, sourceOf, type Source } from './sources.ts';

export const MAX_AGE_MS = 6 * 60 * 60 * 1000;
export const ALL = 'all';
/** First of the stored source keys while nothing is followed, so that a new day is not taken for a change of follows. */
const EXPLORE = 'explore';

export interface View {
	key: string;
	list: FullPagedList<Pin>;
	/** Changes when the list starts over. Also the key under which the grid keeps its position. */
	screen: string;
}

/** What pictures were loaded from, and when. */
interface Origin { keys: string[]; at: number }

/** Someone who has scrolled no further than this is still at the top of Home. */
const NEAR_TOP = 120;

/** Home's pictures. They outlive the screen, so that coming back shows what was there. */
export class Feed {
	/** Null until open() has read what is on the phone. */
	view = $state.raw<View | null>(null);
	/** Newer pictures wait here until the user asks for them. */
	#waiting = $state.raw<FullPagedList<Pin> | null>(null);
	newCount = $state(0);
	/** The pictures of the last time are shown and nobody has touched them yet, so the new ones may just take their place. */
	untouched = $state(false);
	/** The quiet refresh failed. The old pictures stay. */
	quietError = $state.raw<ApiError | null>(null);
	/** By source key, from the last time each one was asked. */
	failures = $state.raw<ReadonlyMap<string, ApiError>>(new Map());

	/** An instance is on. It can only search, so topics work, and people and boards wait until it is off. */
	searchOnly = $state(false);

	#all: View | null = null;
	#tabs = new Map<string, { view: View; at: number }>();
	/** Of the pictures on Home. Something that is not followed any more stays in it, and so do its pictures. */
	#shown: Origin = { keys: [], at: 0 };
	#filters = '';
	/** Which source each pin came from. */
	#origin = new Map<string, string>();
	#refreshes = 0;
	#started = false;
	#screens = 0;
	#opening: Promise<void> | null = null;
	/** Being loaded without the user having asked. */
	#quiet: FullPagedList<Pin> | null = null;
	#quietDone: Promise<void> = Promise.resolve();
	/** Of the pictures that are waiting or on their way. */
	#next: Origin = { keys: [], at: 0 };

	get #working() {
		return this.searchOnly ? follows.list.filter((f) => f.kind === 'topic') : follows.list;
	}
	/** Nothing that is followed can be shown, so Home has the mix of the day. */
	get exploring(): boolean {
		return this.#working.length === 0;
	}
	get sources(): Source[] {
		return this.#sourcesOf(new Date());
	}
	#sourcesOf(day: Date): Source[] {
		return this.exploring ? exploreSources(day) : this.#working.map(sourceOf);
	}

	/** Call it whenever Home appears or the follows may have changed. */
	open(): Promise<void> {
		this.#opening ??= this.#open().finally(() => (this.#opening = null));
		return this.#opening;
	}

	async #open() {
		const keys = this.#keys();
		setSources(this.sources.length);
		const { hideAi, hideShopping } = settings.current;
		const filters = `${hideAi} ${hideShopping}`;
		if (!this.#all) {
			const [kept, pages] = await Promise.all([cache.load(), cache.loadPages()]);
			setPages(pages);
			const pins = kept?.pins.filter(allowPin) ?? [];
			this.#filters = filters;
			if (!kept || pins.length === 0) {
				this.#shown = { keys, at: 0 };
				this.#all = this.#newView(ALL, this.#makeAll());
				this.view = this.#all;
				return;
			}
			this.#shown = { keys: kept.sourceKeys, at: kept.at };
			this.#all = this.#newView(ALL, this.#makeAll(pins));
			this.#started = true;
		}

		const { list } = this.#all;
		const isMix = (known: string[]) => this.exploring && known[0] === EXPLORE;
		const allIn = (known: string[]) => isMix(known) || keys.every((k) => known.includes(k));
		const explored = this.#shown.keys[0] === EXPLORE;
		const isNew = !allIn(this.#shown.keys);
		const atTop = (loadScreen(this.#all.screen)?.scrollTop ?? 0) < NEAR_TOP;
		const refiltered = filters !== this.#filters;
		const active = this.view?.key ?? ALL;
		const age = Date.now() - this.#shown.at;
		if (refiltered) this.#tabs.clear();
		for (const [key, { at }] of this.#tabs) {
			if (Date.now() - at > MAX_AGE_MS || !keys.includes(key)) this.#tabs.delete(key);
		}

		// What waits must have everything that is new, and nothing that is not followed any more.
		const next = this.#next.keys;
		if ((this.#quiet || this.#waiting) && !(allIn(next) && (isMix(next) || next.every((k) => keys.includes(k))))) {
			this.#dropWaiting();
			this.#keep(list.items, this.#shown);
		}
		const comes = this.#quiet !== null || this.#waiting !== null;

		// The first follow fills Home, and without any the mix of the day does. Everything else that is new waits to be
		// asked for, so that nobody loses the pictures they were looking at.
		if (refiltered || (isNew && (this.exploring || list.items.length === 0 || (explored && atTop && !comes)))) {
			this.#filters = filters;
			list.dispose();
			this.#all = this.#newView(ALL, this.#makeAll(list.items.filter(allowPin)));
			void this.#refreshAll();
		} else if (list.error && list.items.length === 0) {
			// The connection may have been changed since. After a refusal only the user tries again.
			if (list.error.kind !== 'refused') void list.retry();
		} else if (this.#started) {
			// The app was closed. What it showed last is only there until something new is.
			this.untouched = true;
			void this.#refreshQuietly();
		} else {
			const error = this.quietError ?? list.error;
			const old = list.items.length > 0 && (age > MAX_AGE_MS || age < 0);
			// A new follow is asked for once, also after a refusal.
			if (error?.kind === 'refused' ? isNew && !allIn(next) : error || isNew || old) void this.#refreshQuietly();
		}
		this.#started = false;
		this.select(active);
	}

	select(key: string) {
		const source = key === ALL ? undefined : this.sources.find((s) => s.key === key);
		if (!source || this.exploring) {
			this.view = this.#all;
			return;
		}
		let tab = this.#tabs.get(key);
		if (!tab) {
			const load = async (cursor: string | null, signal: AbortSignal) => {
				const page = await source.load({ cursor, signal });
				this.#savePages();
				return page;
			};
			tab = { view: this.#newView(key, pagedList<Pin>({ load, leaveOut: leftOut })), at: Date.now() };
			this.#tabs.set(key, tab);
		}
		this.view = tab.view;
	}

	/** Asked for by the user. The old pictures stay until the new ones are here. */
	async refresh(): Promise<void> {
		const { view } = this;
		if (!view) return;
		if (view.key === ALL) return this.#refreshAll();
		await view.list.refresh();
		const tab = this.#tabs.get(view.key);
		if (tab && !view.list.error) tab.at = Date.now();
	}

	/**
	 * An instance was turned on or off. Its pictures come without words, Pinterest's come with them, so what was loaded
	 * before does not fit any more. The next open() loads anew.
	 */
	startOver() {
		this.#dropWaiting();
		this.#all?.list.dispose();
		for (const { view } of this.#tabs.values()) view.list.dispose();
		this.#tabs.clear();
		this.#origin.clear();
		this.#all = null;
		this.view = null;
		this.#started = false;
		this.failures = new Map();
		void cache.forgetPins();
	}

	/** A picture from this source that was loaded already. */
	pictureOf(key: string): Pin | undefined {
		const items = [this.#tabs.get(key)?.view, this.#all].flatMap((v) => v?.list.items ?? []);
		return items.find((pin) => this.#origin.get(pin.id) === key || keysOfPin(pin).includes(key));
	}

	/** Puts the waiting pictures on the screen. */
	showNew() {
		const list = this.#waiting;
		this.#dropWaiting();
		if (!list) return;
		this.#shown = this.#next;
		this.#all?.list.dispose();
		this.#all = this.#newView(ALL, list);
		this.view = this.#all;
	}

	async #refreshAll() {
		this.#dropWaiting();
		this.#refreshes++;
		await this.#all?.list.refresh();
	}

	async #refreshQuietly() {
		const shown = this.#all;
		if (this.#quiet || this.#waiting || !shown) return;
		this.#refreshes++;
		this.#next = { keys: this.#keys(), at: Date.now() };
		const next = (this.#quiet = this.#makeAll());
		await (this.#quietDone = next.start());
		// The user was faster.
		if (this.#quiet !== next) return;
		this.#quiet = null;
		this.quietError = next.error;
		// How the last refresh went does not matter any more.
		shown.list.forgetError();
		if (next.error) return;
		const have = new Set(shown.list.items.map((p) => p.id));
		const count = next.items.filter((p) => !have.has(p.id)).length;
		if (count === 0) {
			this.#shown = { keys: [...new Set([...this.#shown.keys, ...this.#next.keys])], at: this.#next.at };
			return;
		}
		this.#waiting = next;
		this.newCount = count;
	}

	/** Loads newer pictures without touching the old ones. Also tells why those of the last time don't load. */
	retryQuietly = () => (this.#quiet ? this.#quietDone : this.#refreshQuietly());

	#dropWaiting() {
		this.#quiet?.dispose();
		this.#quiet = null;
		this.#waiting = null;
		this.newCount = 0;
		this.untouched = false;
		this.quietError = null;
	}

	#keys(): string[] {
		const keys = this.sources.map((s) => s.key);
		return this.exploring ? [EXPLORE, ...keys] : keys;
	}

	#savePages() {
		void cache.savePages(nextPages(this.sources.map((s) => s.key)));
	}

	#newView(key: string, list: FullPagedList<Pin>): View {
		return { key, list, screen: `home:${key}:${++this.#screens}` };
	}

	#makeAll(pins: Pin[] = []): FullPagedList<Pin> {
		const quietDone = () => this.#quietDone;
		let keys: string[] = [];
		// The mix of the day goes on with the subjects it began with, also after midnight.
		let day = new Date();
		let today = day;
		const load = blend({
			sources: (first) => {
				keys = this.#keys();
				if (first) today = new Date();
				return this.#inOrder(first ? today : day);
			},
			old: (key) => this.#oldPins(key),
			done: (round) => {
				this.#done(round);
				if (!round.first) return;
				day = today;
				const origin = { keys, at: Date.now() };
				if (list === this.#quiet) this.#next = origin;
				else this.#shown = origin;
				this.#keep(round.pins, origin);
			}
		});
		const list = pagedList<Pin>({
			async load(cursor, signal) {
				// The old pictures go on after the new ones. Both at once would get the same page.
				if (cursor !== null && pins.length > 0) await quietDone();
				return load(cursor, signal);
			},
			leaveOut: leftOut,
			initial: pins.length > 0 ? { items: pins, cursor: fromTheStart(this.#inOrder(day)), scrollTop: 0, topId: null } : null
		});
		return list;
	}

	/** For the next start. Without the copy that one loads again, so a failure needs no message. */
	#keep(pins: Pin[], { keys, at }: Origin) {
		void cache.save({ pins, sourceKeys: keys, at });
	}

	/** New follows first, then the others, starting somewhere else each time, so that everybody gets a turn. */
	#inOrder(day: Date): Source[] {
		const all = this.#sourcesOf(day);
		const isNew = (s: Source) => this.#shown.keys.length > 0 && !this.#shown.keys.includes(s.key);
		const known = all.filter((s) => !isNew(s));
		const start = known.length > FIRST_ROUND ? ((Math.floor(Date.now() / MAX_AGE_MS) + this.#refreshes) * FIRST_ROUND) % known.length : 0;
		return [...all.filter(isNew), ...known.slice(start), ...known.slice(0, start)];
	}

	/** Pictures on the screen from this source. After a start of the app the source of a pin is only known from the pin. */
	#oldPins(key: string): Pin[] {
		const { keys } = this.#shown;
		return (this.#all?.list.items ?? []).filter((pin) => {
			const from = this.#origin.get(pin.id) ?? keysOfPin(pin).find((k) => keys.includes(k));
			return from ? from === key : key.startsWith('topic:') && keys.includes(key);
		});
	}

	#done({ first, asked }: Round) {
		const failures = new Map(first ? [] : this.failures);
		for (const { key, error, pins } of asked) {
			if (error) failures.set(key, error);
			else failures.delete(key);
			for (const p of pins) if (!this.#origin.has(p.id)) this.#origin.set(p.id, key);
		}
		this.failures = failures;
		this.#savePages();
	}
}

export const feed = new Feed();
