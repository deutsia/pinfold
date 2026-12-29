// Every sentence here describes what android/.../net/ does. tests/settings/explain.test.ts compares both.
import { t } from '$lib/i18n/index.svelte.ts';
import { hostOf, I2P_INSTANCE, netOf, type InstanceNet } from '$lib/instance.ts';
import type { ImageForm, RouterCode } from '$lib/native/index.ts';

/** The first two work on every phone, the last one only with an I2P app. It could not be tried; the others were found working in December 2026. */
export const KNOWN_INSTANCES: { base: string; images: ImageForm }[] = [
	{ base: 'https://bn.opnxng.com', images: 'query' },
	{ base: 'https://binternet.ducks.party', images: 'query' },
	{ base: I2P_INSTANCE, images: 'path' }
];
export const isKnown = (base: string) => KNOWN_INSTANCES.some((k) => k.base === base);

export const needs = (net: InstanceNet): string | null =>
	net === 'web' ? null : t(net === 'onion' ? 'instance.needsTor' : 'instance.needsI2p');

export const operatorSees = (base: string) =>
	t(netOf(base) === 'web' ? 'instance.sees' : 'instance.seesLess');

/** Under an instance in the list. Those that work like any website need no words. */
export const about = (base: string): string | null => {
	const net = netOf(base);
	return net === 'web' ? null : t(net === 'onion' ? 'instance.onTor' : 'instance.onI2p');
};

/** What people type: without the start, or with a slash at the end. */
export function wholeAddress(typed: string): string {
	const text = typed.trim().replace(/\/+$/, '');
	if (text === '' || /^[a-z][a-z\d+.-]*:\/\//i.test(text)) return text;
	return `${/^[^/:]+\.(?:i2p|onion)(?:[:/]|$)/i.test(text) ? 'http' : 'https'}://${text}`;
}

/** The address as the router would store it, or null when it would refuse it. The router has the last word. */
export function tidy(base: string): string | null {
	const host = hostOf(base);
	const http = /^http:/i.test(base);
	const fits = host.endsWith('.onion') ? /(?:^|\.)[a-z2-7]{56}\.onion$/.test(host)
		: /^(?:[a-z\d-]+\.)+[a-z][a-z\d-]+$/.test(host) && http === host.endsWith('.i2p');
	if (!fits || !/^https?:/i.test(base)) return null;
	const u = new URL(base);
	return u.search || u.hash || u.username || u.password ? null : u.href.replace(/\/+$/, '');
}

/** Why an instance was not turned on. */
export function whyNot(base: string, code: RouterCode | null): string {
	const net = netOf(base);
	switch (code) {
		case 'ROUTE_DOWN':
			return t(net === 'web' ? 'instance.noAnswer' : net === 'i2p' ? 'instance.noAnswerI2p' : 'instance.noAnswerTor');
		case 'OFFLINE':
			return t('instance.offline');
		case 'TIMEOUT':
			return t('instance.slow');
		case 'BAD_CONTENT':
			return t(net === 'web' ? 'instance.notResults' : 'instance.notResultsHidden');
		case 'TOO_MANY':
			return t('instance.tooMany');
		case 'SERVER_ERROR':
			// The I2P app answers like this for an instance that it can't reach.
			return t(net === 'web' ? 'fail.instanceRefuses' : 'instance.notResultsHidden');
		case 'NO_PICTURES':
			return t('instance.noPictures');
		case 'TLS':
			return t('instance.certificate');
		case 'NOT_ALLOWED':
			return t('instance.notAllowed');
		case 'CANCELLED':
			return t('instance.stopped');
		// It looked right, but the router knows better.
		case 'INVALID_ROUTE':
			return addressProblem(base);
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
