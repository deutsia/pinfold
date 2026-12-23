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
export function shortHost(base: string): string {
	const host = hostOf(base);
	return host.length <= 32 ? host : `${host.slice(0, 10)}…${host.slice(-10)}`;
}

/** The address while an instance is on, or null. */
export const instanceOf = (config: RouteConfig | null | undefined): string | null => (config?.mode === 'instance' ? config.base : null);

/** Why Pinfold asks where pictures should come from. `damaged` is also what the first preview's Tor and proxy settings turn into, so its text can't speak of an instance. */
export const WHY_ASK: Record<BlockReason, string> = {
	unset: 'Pinfold no longer knows if you use an instance.',
	damaged: 'Your old setting for loading pictures no longer works.',
	'retired-instance': 'The instance you used no longer works.'
};

/** For the row in Settings. */
export function instanceState({ config, blocked }: Pick<RouteState, 'config' | 'blocked'>): string {
	const base = instanceOf(config);
	if (base) return shortHost(base);
	return config || blocked === 'unset' ? 'Off' : 'Needs your choice';
}
