import type { ApiError, FailureKind } from '../api/types.ts';
import type { RouteConfig } from '../native/index.ts';

export type Remedy = 'retry' | 'connection' | 'details';
export interface FailureText {
	title: string;
	/** For a row in a list that stays. */
	short: string;
	text: string;
	remedies: Remedy[];
}

/** What the current route is called when it does not answer. */
function silentRoute(config: RouteConfig | null): string {
	if (config?.mode === 'tor') return 'Tor is not running. Nothing was sent.';
	if (config?.mode === 'proxy') return 'The proxy does not answer. Nothing was sent.';
	if (config?.mode === 'instance') {
		if (/\.i2p(?:[:/]|$)/i.test(config.base)) return 'I2P or the instance does not answer. Nothing was sent anywhere else.';
		if (/\.onion(?:[:/]|$)/i.test(config.base)) return 'Tor or the instance does not answer. Nothing was sent anywhere else.';
		return 'The instance does not answer. Nothing was sent anywhere else.';
	}
	return 'The connection is down. Nothing was sent.';
}

export function describe(kind: FailureKind, route: RouteConfig | null = null): FailureText {
	switch (kind) {
		case 'offline':
			return {
				title: 'No connection.',
				short: 'No connection. Showing what is on this phone.',
				text: 'This page loads by itself when the connection is back.',
				remedies: ['retry']
			};
		case 'route-down': {
			const title = silentRoute(route);
			return {
				title,
				short: title,
				text: 'Start it and try again, or choose another connection. Pinfold never switches by itself.',
				remedies: ['retry', 'connection']
			};
		}
		case 'route-blocked':
			return {
				title: 'Choose a connection first.',
				short: 'No connection is chosen. Nothing was sent.',
				text: 'Pinfold sends nothing until you have chosen how it reaches Pinterest.',
				remedies: ['connection']
			};
		case 'not-on-route':
			return {
				title: 'This connection cannot do that.',
				short: 'This connection cannot do that.',
				text: 'An instance can search and show pictures. Boards, people and videos need another connection.',
				remedies: ['connection']
			};
		case 'refused':
			return {
				title: 'Pinterest is not answering this phone right now.',
				short: 'Pinterest is not answering right now.',
				text: 'Wait a little, then try again.',
				remedies: ['retry']
			};
		case 'not-found':
			return {
				title: 'This is no longer on Pinterest.',
				short: 'This is no longer on Pinterest.',
				text: 'It was removed, or it is not public.',
				remedies: []
			};
		case 'unreadable':
			return {
				title: 'Pinterest changed something and Pinfold cannot read it.',
				short: 'Pinfold could not read the answer.',
				text: 'An update may be needed.',
				remedies: ['retry', 'details']
			};
		case 'timeout':
			return {
				title: 'The answer took too long.',
				short: 'The answer took too long.',
				text: 'The connection may be slow right now.',
				remedies: ['retry']
			};
		case 'cancelled':
			return { title: 'Stopped.', short: 'Stopped.', text: 'Nothing more is loading.', remedies: ['retry'] };
	}
}

const REFUSED_PAUSE_MS = 15_000;
const firstSeen = new WeakMap<ApiError, number>();

/** How long "Try again" stays locked after Pinterest refused, counted from when the error first showed. */
export function lockedFor(error: ApiError, now = Date.now()): number {
	if (error.kind !== 'refused') return 0;
	const since = firstSeen.get(error) ?? now;
	firstSeen.set(error, since);
	return Math.max(0, since + (error.retryAfterMs || REFUSED_PAUSE_MS) - now);
}
