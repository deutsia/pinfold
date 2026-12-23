import { loadData } from '../data/load.ts';
import { migrate, type MigrationReport } from '../data/migrate.ts';
import { settings } from '../data/settings.svelte.ts';
import type { SaveResult } from '../data/model.ts';
import { clearScreens } from '../list/index.ts';
import { Router, Store, type RouteState } from '../native/index.ts';
import { showAppearance } from './appearance.ts';

export type Phase =
	| 'starting'
	/** What an older version left could not be moved. Nothing of it was changed. */
	| 'move-failed'
	/** The store does not answer. */
	| 'unreadable'
	| 'ready';

/** There from the first start until "Start" was tapped, also when an instance was turned on in between. */
const FIRST_RUN = { ns: 'meta', k: 'first-run' } as const;

let phase = $state<Phase>('starting');
let firstRun = $state(false);
let route = $state.raw<RouteState | null>(null);
let report = $state.raw<MigrationReport | null>(null);
let listening = false;

export const app = {
	get phase() {
		return phase;
	},
	/** The user has not agreed to anything yet: only the first-run screen and the settings may show. */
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

/** What may show before the user has agreed. None of it loads anything by itself. */
const beforeStart = (path: string) => path === '/welcome' || /^\/settings(?:\/|$)/.test(path);
export const mayShow = (path: string): boolean => !firstRun || beforeStart(path);

async function readRoute() {
	if (!listening) {
		listening = true;
		await Router.addListener('route', (next) => {
			route = next;
			// Lists that came from where pictures came from before.
			clearScreens();
		}).catch(() => (listening = false));
	}
	route = await Router.getRoute().catch(() => null);
}

async function isFirstRun(): Promise<boolean> {
	if (settings.current.onboarded) return false;
	if (route?.blocked === 'unset') {
		// If this fails nothing is lost: without a setting the router lets nothing out.
		await Store.write({ ops: [{ ...FIRST_RUN, v: 'true' }] }).catch(() => {});
		return true;
	}
	const { rows } = await Store.read({ ns: 'meta', limit: 500 });
	return rows.some((r) => r.k === FIRST_RUN.k);
}

/**
 * Old data, settings, the instance, then the screens. Never rejects; `app.phase` tells how it went, and calling it again
 * tries again. With `skipMove` the app opens without what could not be moved. The next start tries that again.
 */
export async function boot({ skipMove = false } = {}): Promise<void> {
	phase = 'starting';
	try {
		if (!skipMove) {
			report = await migrate();
			if (report.status === 'failed') {
				await readRoute();
				// The move fails as well when the store does not answer, also for someone who has nothing to move.
				const answers = await Store.read({ ns: 'meta', limit: 1 }).then(() => true, () => false);
				phase = answers ? 'move-failed' : 'unreadable';
				return;
			}
		}
		if (!(await loadData()).ok) {
			phase = 'unreadable';
			return;
		}
		showAppearance(settings.current);
		await readRoute();
		firstRun = await isFirstRun();
		phase = 'ready';
	} catch {
		phase = 'unreadable';
	}
}

export type StartResult = SaveResult | { ok: false; reason: 'route' };

/** "Start" on the first-run screen: the user agrees. Stores the choice first, because a request can follow at once. */
export async function agree(keepOnPhone: boolean): Promise<StartResult> {
	const saved = await settings.set({
		onboarded: true,
		recentSearches: keepOnPhone,
		history: keepOnPhone ? 'keep' : 'off'
	});
	if (!saved.ok) return saved;
	if (!route?.config) {
		try {
			// Not confirmed: when an instance was in use before, this must fail.
			route = await Router.setRoute({ config: { mode: 'direct' } });
		} catch {
			await settings.set({ onboarded: false });
			return { ok: false, reason: 'route' };
		}
	}
	await Store.write({ ops: [{ ...FIRST_RUN, v: null }] }).catch(() => {});
	firstRun = false;
	return saved;
}
