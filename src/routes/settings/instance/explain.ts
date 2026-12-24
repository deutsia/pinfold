// Every sentence here describes what android/.../net/ does. tests/settings/explain.test.ts compares both.
import { t } from '$lib/i18n/index.svelte.ts';
import { hostOf, netOf, type InstanceNet } from '$lib/instance.ts';
import type { ImageForm, RouterCode } from '$lib/native/index.ts';

/** The I2P one could not be tried. The others were found working in December 2026. */
export const KNOWN_INSTANCES: { base: string; images: ImageForm }[] = [
	{ base: 'http://proxyrr4qmb46amdiufytunrs6joupqzedxgakcgddmbwbawjk7a.b32.i2p', images: 'path' },
	{ base: 'https://bn.opnxng.com', images: 'query' },
	{ base: 'https://binternet.ducks.party', images: 'query' }
];

export const needs = (net: InstanceNet): string | null =>
	net === 'web' ? null : t(net === 'onion' ? 'instance.needsTor' : 'instance.needsI2p');

export const operatorSees = (base: string) =>
	t(netOf(base) === 'web' ? 'instance.sees' : 'instance.seesLess');

export function testText(base: string, code: RouterCode | null, ms: number): string {
	const net = netOf(base);
	switch (code) {
		case null:
			return t('instance.works', {
				count: { value: Math.max(0.1, ms / 1000), as: { minimumFractionDigits: 1, maximumFractionDigits: 1 } }
			});
		case 'ROUTE_DOWN':
			return t(net === 'web' ? 'instance.noAnswer' : net === 'i2p' ? 'instance.noAnswerI2p' : 'instance.noAnswerTor');
		case 'OFFLINE':
			return t('instance.offline');
		case 'TIMEOUT':
			return t('instance.slow');
		case 'BAD_CONTENT':
			return t(net === 'web' ? 'instance.notResults' : 'instance.notResultsHidden');
		case 'TLS':
			return t('instance.certificate');
		case 'NOT_ALLOWED':
			return t('instance.notAllowed');
		case 'CANCELLED':
			return t('instance.stopped');
		default:
			return t('instance.notFinished');
	}
}

/** Why the router does not accept this address, as far as it can be told. The router has the last word. */
export function addressProblem(base: string): string {
	const text = base.trim();
	if (text === '') return t('instance.typeAddress');
	if (!/^https?:\/\//i.test(text)) return t('instance.startWith');
	const host = hostOf(text);
	if (host.endsWith('.onion')) return t('instance.badOnion');
	if (host.endsWith('.i2p')) return t('instance.badI2p');
	if (/^http:/i.test(text)) return t('instance.needsHttps');
	return t('instance.badAddress');
}
