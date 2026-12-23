// Every sentence here describes what android/.../net/ does. Change them together: tests/settings/explain.test.ts compares both.
import type { BlockReason, RouteConfig, RouterCode, RouteState } from '$lib/native/index.ts';

export type Mode = RouteConfig['mode'];
/** Which network leads to an instance. The router decides it from the end of the host name. */
export type InstanceNet = 'web' | 'onion' | 'i2p';

/** Fixed in the router for .onion and .i2p instances. */
export const TOR_PORT = 9050;
export const I2P_PORT = 4444;

/** Lower case, as the router stores it. Empty while the address is not one. */
export function hostOf(base: string): string {
	const text = base.trim();
	return URL.canParse(text) ? new URL(text).hostname : '';
}
export function netOf(base: string): InstanceNet {
	const host = hostOf(base);
	return host.endsWith('.onion') ? 'onion' : host.endsWith('.i2p') ? 'i2p' : 'web';
}

export const MODE_NAMES: Record<Mode, string> = { direct: 'Direct', tor: 'Tor', proxy: 'Proxy', instance: 'Binternet instance' };

/** 56 letters of an onion address say nothing to a reader. */
export function shortHost(host: string): string {
	return host.length <= 32 ? host : `${host.slice(0, 10)}…${host.slice(-10)}`;
}

export function routeName(config: RouteConfig): string {
	switch (config.mode) {
		case 'direct':
			return 'Direct';
		case 'tor':
			return `Tor, port ${config.port}`;
		case 'proxy':
			return `Proxy, ${shortHost(config.host)}:${config.port}`;
		case 'instance': {
			const through = { web: '', onion: ' through Tor', i2p: ' through I2P' }[netOf(config.base)];
			return `${shortHost(hostOf(config.base))}${through}`;
		}
	}
}

/** For one row: the route, or why there is none. */
export function stateName({ config, blocked }: Pick<RouteState, 'config' | 'blocked'>): string {
	if (config) return routeName(config);
	return blocked === 'unset' ? 'Not chosen yet. Nothing is sent.' : 'Choose again. Nothing is sent.';
}

export const BLOCKED: Record<BlockReason, string> = {
	unset: 'No connection is chosen yet. Pinfold sends nothing until you choose one.',
	damaged: 'The saved connection could not be read. Pinfold sends nothing until you choose again.',
	'retired-instance': 'The instance you used no longer works. Pinfold sends nothing until you choose again.'
};

const NO_MAKERS = 'Nothing goes to the makers of Pinfold.';

/** The note at the top of the privacy screen. */
export function whatLeaves(
	{ config, blocked, caps }: Pick<RouteState, 'config' | 'blocked' | 'caps'>,
	{ asYouType, follows }: { asYouType: boolean; follows: number }
): string[] {
	if (!config) return [BLOCKED[blocked ?? 'damaged']];
	const more: string[] = [];
	if (caps.browse && follows > 0) more.push('When Home refreshes, Pinterest is also asked for what you follow.');
	if (caps.browse && asYouType) more.push('In the search field, words are sent while you type them.');
	return [sentence(config), ...more, NO_MAKERS];
}

function sentence(config: RouteConfig): string {
	switch (config.mode) {
		case 'direct':
			return 'Searches and pictures go to Pinterest from your own internet address.';
		case 'tor':
			return 'Searches and pictures go to Pinterest through Tor. Pinterest does not see your internet address.';
		case 'proxy':
			return 'Searches and pictures go to Pinterest through your proxy. Pinterest sees the proxy’s address, and the proxy sees yours.';
		case 'instance': {
			const host = shortHost(hostOf(config.base));
			switch (netOf(config.base)) {
				case 'web':
					return `Searches and pictures go to ${host}. Its operator sees them, and your internet address. Pinfold does not contact Pinterest itself.`;
				case 'onion':
					return `Searches and pictures go through Tor to ${host}. Its operator sees them, but not your internet address.`;
				case 'i2p':
					return `Searches and pictures go through I2P to ${host}. Its operator sees them, but not your internet address.`;
			}
		}
	}
}

export interface Facts {
	/** What has to run on the phone first. */
	needs: string | null;
	sees: { who: string; what: string }[];
	works: string;
	/** Limits and things it does not protect against. */
	know: string[];
}

const EVERYTHING = 'Everything in Pinfold.';
const INSTANCE_WORKS =
	'Search and pictures. Not boards, people, videos, details of a picture, online suggestions, pin.it links or old share codes.';

const INSTANCE: Record<InstanceNet, Facts> = {
	web: {
		needs: null,
		sees: [
			{ who: 'The operator of the instance', what: 'Your internet address, your searches and the pictures you load.' },
			{ who: 'Pinterest', what: 'Searches from the instance, not from you. Pinfold does not contact Pinterest itself.' },
			{ who: 'Your network', what: 'That you use this instance. Not your searches or pictures.' }
		],
		works: INSTANCE_WORKS,
		know: ['The operator can record what you do, or change what you see. Pinfold cannot check that.']
	},
	onion: {
		needs: `This needs a Tor app on this phone, such as Orbot, with its SOCKS port at ${TOR_PORT}.`,
		sees: [
			{ who: 'The operator of the instance', what: 'Your searches and the pictures you load. Not your internet address.' },
			{ who: 'Pinterest', what: 'Searches from the instance, not from you. Pinfold does not contact Pinterest itself.' },
			{ who: 'Your network', what: 'That you use Tor. Not what for.' }
		],
		works: INSTANCE_WORKS,
		know: [
			'If Tor stops, nothing is sent. Pinfold never goes around it.',
			'The operator can record what you do, or change what you see. Pinfold cannot check that.',
			'With an http address, the Tor app on this phone can also read your searches.'
		]
	},
	i2p: {
		needs: `This needs an I2P app on this phone, with its HTTP proxy at port ${I2P_PORT}.`,
		sees: [
			{ who: 'The operator of the instance', what: 'Your searches and the pictures you load. Not your internet address.' },
			{ who: 'Pinterest', what: 'Searches from the instance, not from you. Pinfold does not contact Pinterest itself.' },
			{ who: 'Your network', what: 'That you use I2P. Not what for.' }
		],
		works: INSTANCE_WORKS,
		know: [
			'If I2P stops, nothing is sent. Pinfold never goes around it.',
			'The operator can record what you do, or change what you see. Pinfold cannot check that.',
			'The I2P app on this phone can also read your searches.'
		]
	}
};

export function facts(mode: Mode, net: InstanceNet = 'web'): Facts {
	switch (mode) {
		case 'direct':
			return {
				needs: null,
				sees: [
					{ who: 'Pinterest', what: 'Your internet address, your searches, and every picture, board and person you open.' },
					{ who: 'Your network', what: 'That you use Pinterest, and when. Not your searches or pictures.' }
				],
				works: EVERYTHING,
				know: ['With a VPN on, Pinterest sees the address of the VPN instead of yours.']
			};
		case 'tor':
			return {
				needs: `This needs a Tor app on this phone, such as Orbot. Most of them use port ${TOR_PORT}.`,
				sees: [
					{ who: 'Pinterest', what: 'Your searches and what you open, but an address of the Tor network instead of yours.' },
					{ who: 'Your network', what: 'That you use Tor. Not that you use Pinterest.' },
					{ who: 'The last Tor relay', what: 'That someone uses Pinterest. Not who, and not what for.' }
				],
				works: `${EVERYTHING} It is slower, and Pinterest may refuse visitors from Tor.`,
				know: [
					'If Tor stops, nothing is sent. Pinfold never goes around it.',
					'Tor hides your address, not your habits. The same follows or a rare search can still be recognized.'
				]
			};
		case 'proxy':
			return {
				needs: null,
				sees: [
					{ who: 'The operator of the proxy', what: 'Your internet address, and that you use Pinterest. Not your searches or pictures.' },
					{ who: 'Pinterest', what: 'Your searches and what you open, but the address of the proxy instead of yours.' },
					{
						who: 'Your network',
						what: 'The proxy, and also that you use Pinterest, because the way to a proxy is not encrypted. Not your searches or pictures.'
					}
				],
				works: `${EVERYTHING} Pinterest may refuse some proxies.`,
				know: [
					'If the proxy stops, nothing is sent. Pinfold never goes around it.',
					'Proxies that ask for a password do not work.',
					'Newer versions of Android may block a proxy in your own Wi-Fi.'
				]
			};
		case 'instance':
			return INSTANCE[net];
	}
}

/** True when nobody at the other end learns the real address. */
export function hidesAddress(config: RouteConfig | null): boolean {
	return config?.mode === 'tor' || (config?.mode === 'instance' && netOf(config.base) !== 'web');
}

/** Who would newly learn the real address by using or testing `next`. Null = nobody, or it was no secret. */
export function revealsTo(now: Pick<RouteState, 'config' | 'blocked'>, next: RouteConfig): string | null {
	// After damage nobody knows any more what the route was.
	if (!hidesAddress(now.config) && now.blocked !== 'damaged') return null;
	if (hidesAddress(next) || next.mode === 'tor') return null;
	if (next.mode === 'instance') return `the operator of ${shortHost(hostOf(next.base))}`;
	return next.mode === 'proxy' ? 'the operator of the proxy' : 'Pinterest';
}

export function testText(config: RouteConfig, code: RouterCode | null, ms: number): string {
	const net = config.mode === 'instance' ? netOf(config.base) : null;
	const other = net ? 'The instance' : 'Pinterest';
	switch (code) {
		case null:
			return `It works. ${other} answered in ${Math.max(0.1, ms / 1000).toFixed(1)} seconds.`;
		case 'ROUTE_DOWN':
			if (config.mode === 'tor') return `No way through. Is a Tor app running, with port ${config.port}? If it is, Tor may not be connected yet.`;
			if (config.mode === 'proxy') return 'The proxy does not answer, or does not let Pinfold through. Check the address, the port and the kind.';
			if (net === 'onion') return `No way through. Is a Tor app running, with port ${TOR_PORT}? If it is, the instance may be down.`;
			if (net === 'i2p') return `No way through. Is an I2P app running, with port ${I2P_PORT}? If it is, the instance may be down.`;
			return 'There was no answer.';
		case 'OFFLINE':
			return 'This phone has no connection.';
		case 'TIMEOUT':
			return 'The answer took too long. Try again in a moment.';
		case 'BAD_CONTENT':
			return net
				? 'It answers, but not with search results. It may want to check for a browser first, or not be a Binternet instance.'
				: 'It answers, but not with search results. Pinterest may refuse this connection.';
		case 'TLS':
			return 'No secure connection was possible, so nothing was asked. The certificate may be wrong or expired.';
		case 'NOT_ALLOWED':
			return `Pinfold stopped. ${other} led to an address that is not allowed. Some VPN apps cause this.`;
		case 'NEEDS_CONFIRM':
			return 'Pinfold did not test it, because the test would show your internet address.';
		case 'INVALID_ROUTE':
			return 'This is not a valid address. Nothing was sent.';
		case 'CANCELLED':
			return 'The test was stopped because the connection changed.';
		default:
			return 'The connection broke off. Try again in a moment.';
	}
}

/** Why the router does not accept this address, as far as it can be told. The router has the last word. */
export function addressProblem(base: string): string {
	const text = base.trim();
	if (text === '') return 'Type an address, or choose one below.';
	if (!/^https?:\/\//i.test(text)) return 'Start with https://, or with http:// for .onion and .i2p.';
	const host = hostOf(text);
	if (host.endsWith('.onion')) return 'This .onion address is not complete. The name has 56 letters and digits.';
	if (host.endsWith('.i2p')) return 'An .i2p address starts with http:// and has nothing after the name.';
	if (/^http:/i.test(text)) return 'This address must start with https://. Only .onion and .i2p work with http://.';
	return 'This address cannot be used. It must be a public name, such as https://example.org.';
}

/** Found working in December 2026, except the I2P one, which could not be tried. */
export const KNOWN_INSTANCES: { base: string; images: 'query' | 'path'; note: string }[] = [
	{ base: 'https://bn.opnxng.com', images: 'query', note: 'Its operator sees your address' },
	{ base: 'https://binternet.ducks.party', images: 'query', note: 'Its operator sees your address' },
	{
		base: 'http://proxyrr4qmb46amdiufytunrs6joupqzedxgakcgddmbwbawjk7a.b32.i2p',
		images: 'path',
		note: 'Through I2P. Not tried by the makers of Pinfold'
	}
];
