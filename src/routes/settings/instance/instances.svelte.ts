import { page } from '$app/state';
import { app } from '$lib/app/index.ts';
import { openScreen } from '$lib/app/moves.svelte.ts';
import type { SaveResult } from '$lib/data/model.ts';
import { MAX_INSTANCES, settings } from '$lib/data/settings.svelte.ts';
import { list, t } from '$lib/i18n/index.svelte.ts';
import { I2P_INSTANCE, instanceOf, shortAddress } from '$lib/instance.ts';
import { Router, type RouteConfig, type RouterCode } from '$lib/native/index.ts';
import { offerUndo, toast } from '$lib/ui/index.ts';
import { isKnown, KNOWN_INSTANCES } from './explain.ts';

const PAGE = '/settings/instance';

/** The address that is asked whether it answers. */
let checking = $state<string | null>(null);
/** The last one that was not turned on, and why. */
let refused = $state.raw<{ base: string; code: RouterCode } | null>(null);
/** The one that was on before it was turned off. */
let before: string | null = null;
/** Counts the checks, so that one that was stopped or replaced changes nothing. */
let run = 0;

const used = () => instanceOf(app.route?.config);
/** The user's own, also the one that older versions kept elsewhere. */
const own = () => [...new Set([...settings.current.instances, settings.current.instance, used() ?? ''])].filter((b) => b !== '' && !isKnown(b));
const store = (bases: string[]): Promise<SaveResult> =>
	settings.set({ instances: [...new Set(bases)].filter((b) => !isKnown(b)), instance: '' });

async function apply(config: RouteConfig, done: string) {
	// So that it is still in the list afterwards.
	if (own().length > settings.current.instances.length) await store(own());
	try {
		await Router.setRoute({ config, confirmed: true });
		toast(done);
	} catch {
		toast(t('fail.notChanged'));
	}
}

/** The instances to pick from. A check goes on when the page is left, and then says how it ended. */
export const instances = {
	/** The one that is on, or null. */
	get used() {
		return used();
	},
	/** What the switch turns on: the one from before, else the user's newest, else the first that comes with Pinfold. */
	get last(): string {
		return before ?? own().at(-1) ?? KNOWN_INSTANCES[0].base;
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
	/** The reason was read. */
	forget() {
		refused = null;
	},
	stop() {
		run++;
		checking = null;
	},
	/**
	 * Turned on only once it has answered, so that nobody is left with an app that shows nothing.
	 * Call it only after the user was told who will see what: nothing asks again.
	 */
	async use(base: string): Promise<void> {
		const mine = ++run;
		const epoch = app.route?.epoch;
		refused = null;
		checking = base;
		const { code, images } = await Router.testRoute({ config: { mode: 'instance', base }, confirmed: true })
			.catch(() => ({ code: 'IO' as const, images: null }));
		if (mine !== run) return;
		checking = null;
		// Another choice was made meanwhile.
		if (app.route?.epoch !== epoch) return;
		if (code === null) {
			const done = base === I2P_INSTANCE ? t('instance.nowUsingI2p') : t('instance.nowUsing', { name: shortAddress(base) });
			return apply({ mode: 'instance', base, images: images ?? undefined }, done);
		}
		refused = { base, code };
		if (page.url.pathname !== PAGE) toast(t('instance.notUsed'), { label: t('instance.showWhy'), run: () => openScreen(PAGE), offer: true });
	},
	/** Like use(), only after the user was told. */
	turnOff(): Promise<void> {
		instances.stop();
		refused = null;
		before = used();
		return apply({ mode: 'direct' }, t(used() ? 'instance.off' : 'instance.nowWithout'));
	},
	/** Puts an address in the list, or in the place of the one it corrects. */
	keep(base: string, instead: string | null): Promise<SaveResult> {
		return store(instead && own().includes(instead) ? own().map((b) => (b === instead ? base : b)) : [...own(), base]);
	},
	async remove(base: string): Promise<void> {
		const at = own().indexOf(base);
		const r = await store(own().filter((b) => b !== base));
		if (!r.ok) return void toast(t('fail.notRemoved'));
		if (refused?.base === base) refused = null;
		if (before === base) before = null;
		offerUndo('instance', [base], (b) => b, () => store(own().toSpliced(at, 0, base)), {
			say: (all) => ({ text: t('instance.removed', { names: list(all.map(shortAddress)) }) }),
			still: (b) => !own().includes(b)
		});
	}
};
