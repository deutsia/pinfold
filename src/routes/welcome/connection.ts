import { instanceOf, netOf } from '$lib/instance.ts';
import type { RouteConfig } from '$lib/native/index.ts';

/** Who sees what is searched for. One sentence that is true with and without an instance. */
export function whoSees(config: RouteConfig | null): string {
	const base = instanceOf(config);
	if (!base) return 'Pinterest sees what you search for, and your internet address.';
	return netOf(base) === 'web'
		? 'The instance you chose sees what you search for, and your internet address.'
		: 'The instance you chose sees what you search for, but not your internet address.';
}
