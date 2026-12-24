// Every sentence here describes what android/.../net/ does. tests/settings/explain.test.ts compares both.
import { t } from '$lib/i18n/index.svelte.ts';
import { instanceOf, netOf, shortHost, whyAsk } from '$lib/instance.ts';
import type { RouteState } from '$lib/native/index.ts';

/** The note at the top of the privacy screen. */
export function howItWorks(
	{ config, blocked }: Pick<RouteState, 'config' | 'blocked'>,
	{ asYouType, follows }: { asYouType: boolean; follows: number }
): string[] {
	if (!config) return [whyAsk(blocked ?? 'damaged'), t('privacy.blocked')];
	const base = instanceOf(config);
	if (base) {
		return [
			t('privacy.through', { name: shortHost(base) }),
			t(netOf(base) === 'web' ? 'privacy.operatorSees' : 'privacy.operatorSeesLess'),
			t('privacy.noSwitch')
		];
	}
	const more: string[] = [];
	if (follows > 0) more.push(t('privacy.directFollows'));
	if (asYouType) more.push(t('privacy.directTyping'));
	return [t('privacy.direct'), ...more];
}
