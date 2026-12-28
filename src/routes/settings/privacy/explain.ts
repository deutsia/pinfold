// Every sentence here describes what android/.../net/ does. tests/settings/explain.test.ts compares both.
import { t } from '$lib/i18n/index.svelte.ts';
import { instanceOf, netOf, shortAddress, whyAsk } from '$lib/instance.ts';
import type { RouteState } from '$lib/native/index.ts';

/** Under "What websites see". */
export function howItWorks(
	{ config, blocked }: Pick<RouteState, 'config' | 'blocked'>,
	follows: number
): string[] {
	if (!config) return [whyAsk(blocked ?? 'damaged'), t('privacy.blocked')];
	const base = instanceOf(config);
	if (base) {
		return [
			t('privacy.through', { name: shortAddress(base) }),
			t(netOf(base) === 'web' ? 'privacy.operatorSees' : 'privacy.operatorSeesLess'),
			t('privacy.related'),
			t('privacy.noSwitch')
		];
	}
	return follows > 0 ? [t('privacy.direct'), t('privacy.directFollows')] : [t('privacy.direct')];
}
