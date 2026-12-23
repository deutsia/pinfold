import type { RouteConfig } from '$lib/native/index.ts';

/** What Pinterest and others get to see. One sentence that is true for the chosen connection. */
export function whoSees(config: RouteConfig | null): string {
	switch (config?.mode) {
		case 'tor':
			return 'Pinterest sees what you search for, but not your internet address. You chose Tor.';
		case 'proxy':
			return 'Pinterest sees what you search for, and the address of the proxy you chose.';
		case 'instance':
			return /\.(?:onion|i2p)(?:[:/]|$)/i.test(config.base)
				? 'The instance you chose sees what you search for, but not your internet address.'
				: 'The instance you chose sees what you search for and your internet address.';
		default:
			return 'Pinterest sees what you search for, and your internet address unless you choose another connection.';
	}
}
