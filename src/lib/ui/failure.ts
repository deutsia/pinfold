import { t, type Key, type Places } from '../i18n/index.svelte.ts';
import type { ApiError, FailureKind } from '../api/types.ts';
import { instanceOf, netOf } from '../instance.ts';
import type { RouteConfig } from '../native/index.ts';

export type Remedy = 'retry' | 'instance' | 'details' | 'library' | 'choose' | 'off';
export interface FailureText {
	title: string;
	/** For a row in a list that stays. */
	short: string;
	text: string;
	remedies: Remedy[];
}

/** A text without places for values. */
type Plain = { [K in Key]: [Places[K]] extends [never] ? K : never }[Key];

const CHECK = { web: 'fail.checkWeb', i2p: 'fail.checkI2p', onion: 'fail.checkTor' } as const;

/** `config` tells who was asked: Pinterest, or the instance that is on. */
export function describe(kind: FailureKind, config: RouteConfig | null = null): FailureText {
	const base = instanceOf(config);
	const words = (title: Plain, text: Plain, remedies: Remedy[], short = title): FailureText => ({
		title: t(title), short: t(short), text: t(text), remedies
	});
	const said = (title: Plain, text: Plain, ...remedies: Remedy[]) =>
		words(title, text, base && remedies.includes('retry') ? [...remedies, 'instance'] : remedies);
	switch (kind) {
		case 'offline':
			return words('fail.offline', 'fail.offlineText', ['retry', 'library'], 'fail.offlineShort');
		case 'route-down':
			return base
				? said('fail.instanceDown', CHECK[netOf(base)], 'retry')
				: said('fail.pinterestDown', 'fail.wait', 'retry');
		case 'route-blocked':
			return words('fail.blocked', 'fail.blockedText', ['choose']);
		case 'not-on-route':
			return said('fail.notWithInstance', 'fail.notWithInstanceText', 'off');
		case 'refused':
			return base
				? said('fail.instanceRefuses', CHECK[netOf(base)], 'retry')
				: words('fail.pinterestRefuses', 'fail.wait', ['retry']);
		case 'not-found':
			return said('fail.gone', 'fail.goneText');
		case 'unreadable':
			return base
				? said('fail.instanceUnreadable', 'fail.instanceUnreadableText', 'retry')
				: words('fail.unreadable', 'fail.unreadableText', ['retry', 'details']);
		case 'timeout':
			return said('fail.slow', base && netOf(base) !== 'web' ? CHECK[netOf(base)] : 'fail.slowText', 'retry');
		case 'cancelled':
			return words('fail.stopped', 'fail.stoppedText', ['retry']);
	}
}

const REFUSED_PAUSE_MS = 15_000;
const firstSeen = new WeakMap<ApiError, number>();

/** How long "Try again" stays locked after a refusal, counted from when the error first showed. */
export function lockedFor(error: ApiError, now = Date.now()): number {
	if (error.kind !== 'refused') return 0;
	const since = firstSeen.get(error) ?? now;
	firstSeen.set(error, since);
	return Math.max(0, since + (error.retryAfterMs || REFUSED_PAUSE_MS) - now);
}
