import { loadData } from '../data/load.ts';
import { migrate, type MigrationReport } from '../data/migrate.ts';
import { settings } from '../data/settings.svelte.ts';
import type { SaveResult } from '../data/model.ts';
import { feed } from '../feed/feed.svelte.ts';
import { health } from '../instance-health.svelte.ts';
import { instanceOf } from '../instance.ts';
import { clearScreens } from '../list/index.ts';
import { codeOf, Router, Store, type RouteState } from '../native/index.ts';
import { followLanguage } from './language.ts';
import { showAppearance } from './appearance.ts';

export type Phase =
	| 'starting'
	/** What an older version left could not be moved. Nothing of it was changed. */
	| 'move-failed'
	/** The store does not answer. */
	| 'unreadable'
	| 'ready';

let phase = $state<Phase>('starting');
let full = $state(false);
let firstRun = $state(false);
let route = $state.raw<RouteState | null>(null);
let report = $state.raw<MigrationReport | null>(null);
let listening = false;

export const app = {
	get phase() {
		return phase;
	},
	/** The phone has no room left, and `phase` is 'unreadable' only because of that: SQLite needs some to read as well. */
	get full() {
		return full;
	},
	/** The button on the first screen was not tapped yet. Until then the router lets nothing out. */
	get firstRun() {
		return firstRun;
	},
	/** Null when the router did not answer; then no request works either. */
	get route() {
		return route;
	},
	get report() {
		return report;
	}
};

export const mayShow = (path: string): boolean => !firstRun || path === '/welcome';

function take(next: RouteState | null) {
	route = next;
	feed.searchOnly = instanceOf(next?.config) !== null;
}

async function readRoute() {
	if (!listening) {
		listening = true;
		await Router.addListener('route', (next) => {
			take(next);
			// Lists that came from where pictures came from before.
			clearScreens();
			health.forget();
			feed.startOver();
		}).catch(() => (listening = false));
		await Router.addListener('picture', health.came).catch(() => {});
	}
	take(await Router.getRoute().catch(() => null));
}

/**
 * Old data, settings, the instance, then the screens. Never rejects; `app.phase` tells how it went, and calling it again
 * tries again. With `skipMove` the app opens without what could not be moved. The next start tries that again.
 */
export async function boot({ skipMove = false } = {}): Promise<void> {
	phase = 'starting';
	full = false;
	const unreadable = (isFull: boolean) => {
		full = isFull;
		phase = 'unreadable';
	};
	try {
		// Before the move, which gives names to old lists.
		await followLanguage();
		if (!skipMove) {
			report = await migrate();
			if (report.status === 'failed') {
				await readRoute();
				// The move fails as well when the store does not answer, also for someone who has nothing to move.
				await Store.read({ ns: 'meta', limit: 1 }).then(() => (phase = 'move-failed'), (e) => unreadable(codeOf(e) === 'STORAGE_FULL'));
				return;
			}
		}
		const loaded = await loadData();
		if (!loaded.ok) return unreadable(loaded.reason === 'full');
		showAppearance(settings.current);
		await readRoute();
		firstRun = !settings.current.onboarded && route?.blocked === 'unset';
		phase = 'ready';
	} catch (e) {
		unreadable(codeOf(e) === 'STORAGE_FULL');
	}
}

/** The button on the first screen. Stores that first, because a request can follow at once. */
export async function begin(): Promise<SaveResult> {
	const saved = await settings.set({ onboarded: true });
	if (!saved.ok) return saved;
	try {
		// Not confirmed: when an instance was in use before, this must fail.
		if (!route?.config) route = await Router.setRoute({ config: { mode: 'direct' } });
	} catch (e) {
		// Then the app opens and asks about the instance. Until that is answered nothing loads.
		if (codeOf(e) !== 'NEEDS_CONFIRM') {
			await settings.set({ onboarded: false });
			return { ok: false, reason: 'error' };
		}
	}
	firstRun = false;
	return saved;
}
