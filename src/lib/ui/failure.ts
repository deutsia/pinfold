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
				text: "This page loads by itself once you're back online.",
				remedies: ['retry']
			};
		case 'route-down':
			return base
				? said("The instance isn't answering.", CHECK[netOf(base)], 'retry')
				: said("Pinterest can't be reached right now.", 'Wait a little, then try again.', 'retry');
		case 'route-blocked':
			return {
				title: 'Your instance setting needs a look.',
				short: 'Your instance setting needs a look.',
				text: 'Pick an instance, or go on without one, and pictures load again.',
				remedies: ['instance']
			};
		case 'not-on-route':
			return said(
				"This doesn't work with an instance.",
				'An instance can search and show pictures. Turn it off to see boards, people and videos.',
				'instance'
			);
		case 'refused':
			return base
				? said("The instance isn't answering right now.", CHECK[netOf(base)], 'retry')
				: {
						title: "Pinterest isn't answering right now.",
						short: "Pinterest isn't answering right now.",
						text: 'Wait a little, then try again.',
						remedies: ['retry']
					};
		case 'not-found':
			return said('This is no longer on Pinterest.', "It was removed, or it isn't public.");
		case 'unreadable':
			return base
				? said("Pinfold can't read what the instance sent.", 'It may not be a Binternet instance, or it only works in a browser.', 'retry')
				: {
						title: "Pinfold couldn't read what Pinterest sent.",
						short: "Pinfold couldn't read what Pinterest sent.",
						text: 'Try again. If it keeps happening, Pinfold may need an update.',
						remedies: ['retry', 'details']
					};
		case 'timeout':
			return said(
				'This is taking too long.',
				base && netOf(base) !== 'web' ? CHECK[netOf(base)] : 'The connection may be slow right now.',
				'retry'
			);
		case 'cancelled':
			return { title: 'Stopped.', short: 'Stopped.', text: 'You can load it again at any time.', remedies: ['retry'] };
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
