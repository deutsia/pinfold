import { t } from './i18n/index.svelte.ts';
import type { BlockReason, RouteConfig, RouteState } from './native/index.ts';

/** Which network leads to an instance. The router decides it from the end of the host name. */
export type InstanceNet = 'web' | 'onion' | 'i2p';

/** Lower case, as the router stores it. Empty while the address is not one. */
export function hostOf(base: string): string {
	try {
		return new URL(base.trim()).hostname;
	} catch {
		return '';
	}
}

export function netOf(base: string): InstanceNet {
	const host = hostOf(base);
	return host.endsWith('.onion') ? 'onion' : host.endsWith('.i2p') ? 'i2p' : 'web';
}

/** 56 letters of an onion address say nothing to a reader. */
const short = (text: string) => (text.length <= 32 ? text : `${text.slice(0, 10)}…${text.slice(-10)}`);

/** With the port and the path, because one website can have several instances. */
export function shortAddress(base: string): string {
	const host = hostOf(base);
	if (!host) return '';
	const { port, pathname } = new URL(base.trim());
	return short(host) + (port && `:${port}`) + short(pathname.replace(/\/+$/, ''));
}

/** The one that comes with Pinfold. Its address says nothing to a reader either. */
export const I2P_INSTANCE = 'http://proxyrr4qmb46amdiufytunrs6joupqzedxgakcgddmbwbawjk7a.b32.i2p';
export const nameOf = (base: string): string => (base === I2P_INSTANCE ? t('instance.i2pName') : shortAddress(base));

/** The address while an instance is on, or null. */
export const instanceOf = (config: RouteConfig | null | undefined): string | null => (config?.mode === 'instance' ? config.base : null);

/** Why Pinfold asks where pictures should come from. `damaged` is also what the first preview's Tor and proxy settings turn into, so its text can't speak of an instance. */
const WHY_ASK = { unset: 'instance.whyUnset', damaged: 'instance.whyDamaged', 'retired-instance': 'instance.whyRetired' } as const;
export const whyAsk = (reason: BlockReason): string => t(WHY_ASK[reason]);

/** For the row in Settings and in Privacy. */
export function instanceState({ config, blocked }: Pick<RouteState, 'config' | 'blocked'>): string {
	const base = instanceOf(config);
	if (base) return nameOf(base);
	return t(config || blocked === 'unset' ? 'privacy.instanceOff' : 'instance.stateChoice');
}
