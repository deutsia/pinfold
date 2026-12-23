// Every sentence here describes what android/.../net/ does. tests/settings/explain.test.ts compares both.
import { hostOf, netOf, type InstanceNet } from '$lib/instance.ts';
import type { ImageForm, RouterCode } from '$lib/native/index.ts';

/** The I2P one could not be tried. The others were found working in December 2026. */
export const KNOWN_INSTANCES: { base: string; images: ImageForm }[] = [
	{ base: 'http://proxyrr4qmb46amdiufytunrs6joupqzedxgakcgddmbwbawjk7a.b32.i2p', images: 'path' },
	{ base: 'https://bn.opnxng.com', images: 'query' },
	{ base: 'https://binternet.ducks.party', images: 'query' }
];

export const NEEDS: Record<InstanceNet, string | null> = {
	web: null,
	onion: 'Needs a Tor app running on this phone, such as Orbot.',
	i2p: 'Needs an I2P app running on this phone.'
};

export const operatorSees = (base: string) =>
	netOf(base) === 'web'
		? 'Whoever runs the instance can see your searches and your internet address.'
		: 'Whoever runs the instance can see your searches, but not your internet address.';

export function testText(base: string, code: RouterCode | null, ms: number): string {
	const net = netOf(base);
	switch (code) {
		case null:
			return `It works. It answered in ${Math.max(0.1, ms / 1000).toFixed(1)} seconds.`;
		case 'ROUTE_DOWN':
			if (net === 'web') return 'No answer. The instance may be down.';
			return `No answer. Is your ${net === 'i2p' ? 'I2P' : 'Tor'} app running? If it is, the instance may be down.`;
		case 'OFFLINE':
			return 'This phone is offline.';
		case 'TIMEOUT':
			return 'It took too long to answer. Try again in a moment.';
		case 'BAD_CONTENT':
			return net === 'web'
				? 'It answered, but not with search results. It may not be a Binternet instance, or it only lets browsers in.'
				: 'It answered, but not with search results. The instance may be down, or not be a Binternet instance.';
		case 'TLS':
			return 'No secure connection was possible. Its certificate may have expired.';
		case 'NOT_ALLOWED':
			return 'It led to an address that Pinfold does not open. Some VPN apps cause this.';
		case 'CANCELLED':
			return 'The test was stopped.';
		default:
			return 'The test did not finish. Try again in a moment.';
	}
}

/** Why the router does not accept this address, as far as it can be told. The router has the last word. */
export function addressProblem(base: string): string {
	const text = base.trim();
	if (text === '') return 'Type an address, or pick one above.';
	if (!/^https?:\/\//i.test(text)) return 'Start with https://, or with http:// for .i2p and .onion.';
	const host = hostOf(text);
	if (host.endsWith('.onion')) return 'This .onion address is not complete. The name has 56 letters and digits.';
	if (host.endsWith('.i2p')) return 'An .i2p address starts with http:// and has nothing after the name.';
	if (/^http:/i.test(text)) return 'This address must start with https://. Only .i2p and .onion work with http://.';
	return 'This address cannot be used. It must be a public name, such as https://example.org.';
}
