import { page } from '$app/state';
import { ApiError, toApiError } from '$lib/api/index.ts';
import { INSTANCE_PAUSE_MS, refused as refusal } from '$lib/api/request.ts';
import { app } from '$lib/app/index.ts';
import { openScreen } from '$lib/app/moves.svelte.ts';
import type { SaveResult } from '$lib/data/model.ts';
import { MAX_INSTANCES, settings } from '$lib/data/settings.svelte.ts';
import { list, t } from '$lib/i18n/index.svelte.ts';
import { health } from '$lib/instance-health.svelte.ts';
import { I2P_INSTANCE, instanceOf, shortAddress } from '$lib/instance.ts';
import { Router, type RouteConfig, type RouterCode } from '$lib/native/index.ts';
import { offerUndo, toast } from '$lib/ui/index.ts';
import { isKnown, KNOWN_INSTANCES } from './explain.ts';

const PAGE = '/settings/instance';

/** The address that is asked whether it answers. */
let checking = $state<string | null>(null);
/** The last one that was not turned on, and why. */
let refused = $state.raw<{ base: string; code: RouterCode } | null>(null);
/** Another one that gets too many requests is not asked again for a minute. */
let resting = $state<string | null>(null);
let rest: ReturnType<typeof setTimeout> | undefined;
/** Counts the checks, so that one that was stopped or replaced changes nothing. */
let run = 0;

const used = () => instanceOf(app.route?.config);
/** The user's own, also the one that older versions kept elsewhere. */
const own = () => [...new Set([...settings.current.instances, settings.current.instance, used() ?? ''])].filter((b) => b !== '' && !isKnown(b));
const checkId = (n: number) => `check-${n}`;
/** `last` is the one that was used last. It is forgotten when it is no longer in the list. */
const store = (bases: string[], last = settings.current.instance): Promise<SaveResult> =>
	settings.set({ instances: [...new Set(bases)].filter((b) => !isKnown(b)), instance: isKnown(last) || bases.includes(last) ? last : '' });

/** The same pauses as after a search. */
function errorOf(code: RouterCode): ApiError {
	if (code === 'TOO_MANY') return refusal(429);
	const { kind, status } = toApiError(Object.assign(new Error(code), { code }));
	return new ApiError(kind, status, kind === 'refused' || code === 'BAD_CONTENT' ? INSTANCE_PAUSE_MS : 0);
}
/** For the bar. Only what the instance itself did counts: without a connection nothing is known about it. */
const tell = (code: RouterCode | null) => health.checked(code === null || code === 'NO_PICTURES' ? null : errorOf(code), code === null);

async function apply(config: RouteConfig, done: string): Promise<boolean> {
	const last = instanceOf(config) ?? used();
	// So that it is still in the list afterwards.
	if (own().length > settings.current.instances.length) await store(own());
	try {
		await Router.setRoute({ config, confirmed: true });
		toast(done);
	} catch {
		toast(t('fail.notChanged'));
		return false;
	}
	// For the switch, also after a restart.
	if (last && last !== settings.current.instance) await store(own(), last);
	return true;
}

/** The instances to pick from. A check goes on when the page is left, and then says how it ended. */
export const instances = {
	/** The one that is on, or null. */
	get used() {
		return used();
	},
	/** What the switch turns on: the one that was used last, else the user's newest, else the first that comes with Pinfold. */
	get last(): string {
		return settings.current.instance || (own().at(-1) ?? KNOWN_INSTANCES[0].base);
	},
	get own() {
		return own();
	},
	/** One more has no place. None is dropped for it. */
	get full() {
		return own().length >= MAX_INSTANCES;
	},
	get checking() {
		return checking;
	},
	get refused() {
		return refused;
	},
	/** Too many requests: it is not asked before this is over. */
	rests: (base: string) => (base === used() ? health.tooMany : base === resting),
	/** The reason was read. */
	forget() {
		refused = null;
	},
	/** Also ends what is under way, so that nothing more is asked. */
	stop() {
		if (checking) Router.cancel({ id: checkId(run) }).catch(() => {});
		run++;
		checking = null;
	},
	/**
	 * Turned on only once it has answered and sent a picture, so that nobody is left with an app that shows nothing.
	 * The one that is on is only checked.
	 * Call it only after the user was told who will see what: nothing asks again.
	 */
	async use(base: string): Promise<void> {
		instances.stop();
		if (instances.rests(base)) return void (refused = { base, code: 'TOO_MANY' });
		const mine = ++run;
		const again = base === used();
		const epoch = app.route?.epoch;
		refused = null;
		checking = base;
		// After an error it is left alone for a few seconds, also by somebody who taps quickly.
		const wait = again ? health.restMs() : 0;
		if (wait > 0) await new Promise((go) => setTimeout(go, wait));
		if (mine !== run) return;
		const { code, images } = await Router.testRoute({ id: checkId(mine), config: { mode: 'instance', base }, confirmed: true })
			.catch(() => ({ code: 'IO' as const, images: null }));
		if (mine !== run) return;
		checking = null;
		// Another choice was made meanwhile.
		if (app.route?.epoch !== epoch) return;
		if (again) tell(code);
		if (code === null) {
			if (again) return;
			const done = base === I2P_INSTANCE ? t('instance.nowUsingI2p') : t('instance.nowUsing', { name: shortAddress(base) });
			if (await apply({ mode: 'instance', base, images: images ?? undefined }, done)) tell(null);
			return;
		}
		if (!again && code === 'TOO_MANY') {
			resting = base;
			clearTimeout(rest);
			rest = setTimeout(() => (resting = null), errorOf(code).retryAfterMs);
		}
		const away = page.url.pathname !== PAGE;
		// Later the bar goes by what was asked for since.
		if (away && again) return;
		refused = { base, code };
		if (away) toast(t('instance.notUsed'), { label: t('instance.showWhy'), run: () => openScreen(PAGE), offer: true });
	},
	/** Like use(), only after the user was told. False when it stayed on. */
	async turnOff(): Promise<boolean> {
		instances.stop();
		refused = null;
		return apply({ mode: 'direct' }, t(used() ? 'instance.off' : 'instance.nowWithout'));
	},
	/** Puts an address in the list, or in the place of the one it corrects. */
	keep(base: string, instead: string | null): Promise<SaveResult> {
		if (!instead || !own().includes(instead)) return store([...own(), base]);
		// The corrected address is still the one that was used last.
		const { instance } = settings.current;
		return store(own().map((b) => (b === instead ? base : b)), instead === instance ? base : instance);
	},
	async remove(base: string): Promise<void> {
		const at = own().indexOf(base);
		const { instance } = settings.current;
		const r = await store(own().filter((b) => b !== base));
		if (!r.ok) return void toast(t('fail.notRemoved'));
		if (refused?.base === base) refused = null;
		offerUndo('instance', [base], (b) => b, () => store(own().toSpliced(at, 0, base), settings.current.instance || instance), {
			say: (all) => ({ text: t('instance.removed', { names: list(all.map(shortAddress)) }) }),
			still: (b) => !own().includes(b)
		});
	}
};
