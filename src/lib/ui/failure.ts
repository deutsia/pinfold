import type { ApiError, FailureKind } from '../api/types.ts';
import { instanceOf, netOf } from '../instance.ts';
import type { RouteConfig } from '../native/index.ts';

export type Remedy = 'retry' | 'instance' | 'details';
export interface FailureText {
	title: string;
	/** For a row in a list that stays. */
	short: string;
	text: string;
	remedies: Remedy[];
}

const CHECK = {
	web: 'It may be down. Try again, or pick another one.',
	i2p: 'Check that your I2P app is running, then try again.',
	onion: 'Check that your Tor app is running, then try again.'
};

/** `config` tells who was asked: Pinterest, or the instance that is on. */
export function describe(kind: FailureKind, config: RouteConfig | null = null): FailureText {
	const base = instanceOf(config);
	const said = (title: string, text: string, ...remedies: Remedy[]): FailureText => ({
		title, short: title, text, remedies: base && remedies.includes('retry') ? [...remedies, 'instance'] : remedies
	});
	switch (kind) {
		case 'offline':
			return {
				title: 'No connection.',
				short: 'No connection. Showing what is on this phone.',
				text: 'This page loads by itself when the connection is back.',
				remedies: ['retry']
			};
		case 'route-down':
			return base
				? said('The instance is not answering.', CHECK[netOf(base)], 'retry')
				: said('Pinterest cannot be reached right now.', 'Wait a little, then try again.', 'retry');
		case 'route-blocked':
			return {
				title: 'Your instance setting needs a look.',
				short: 'Your instance setting needs a look.',
				text: 'Nothing loads until you pick an instance or go on without one.',
				remedies: ['instance']
			};
		case 'not-on-route':
			return said(
				'The instance cannot do that.',
				'It can search and show pictures. Turn it off to see boards, people and videos.',
				'instance'
			);
		case 'refused':
			return base
				? said('The instance is not answering right now.', CHECK[netOf(base)], 'retry')
				: {
						title: 'Pinterest is not answering this phone right now.',
						short: 'Pinterest is not answering right now.',
						text: 'Wait a little, then try again.',
						remedies: ['retry']
					};
		case 'not-found':
			return said('This is no longer on Pinterest.', 'It was removed, or it is not public.');
		case 'unreadable':
			return base
				? said('Pinfold cannot read what the instance sent.', 'It may not be a Binternet instance, or it only lets browsers in.', 'retry')
				: {
						title: 'Pinterest changed something and Pinfold cannot read it.',
						short: 'Pinfold could not read the answer.',
						text: 'An update may be needed.',
						remedies: ['retry', 'details']
					};
		case 'timeout':
			return said(
				'The answer took too long.',
				base && netOf(base) !== 'web' ? CHECK[netOf(base)] : 'The connection may be slow right now.',
				'retry'
			);
		case 'cancelled':
			return { title: 'Stopped.', short: 'Stopped.', text: 'Nothing more is loading.', remedies: ['retry'] };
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
