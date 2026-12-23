// Every sentence here describes what android/.../net/ does. tests/settings/explain.test.ts compares both.
import { instanceOf, netOf, shortHost, WHY_ASK } from '$lib/instance.ts';
import type { RouteState } from '$lib/native/index.ts';

/** The note at the top of the privacy screen. */
export function whatLeaves(
	{ config, blocked }: Pick<RouteState, 'config' | 'blocked'>,
	{ asYouType, follows }: { asYouType: boolean; follows: number }
): string[] {
	if (!config) return [WHY_ASK[blocked ?? 'damaged'], 'Nothing loads until you choose.'];
	const base = instanceOf(config);
	if (base) {
		return [
			`Searches and pictures go through ${shortHost(base)}.`,
			netOf(base) === 'web'
				? 'Whoever runs it can see your searches and your internet address.'
				: 'Whoever runs it can see your searches, but not your internet address.',
			'If it does not answer, Pinfold does not go to Pinterest instead.'
		];
	}
	const more: string[] = [];
	if (follows > 0) more.push('Home also asks it for what you follow.');
	if (asYouType) more.push('Suggestions send words while you type them.');
	return ['Pictures come from Pinterest, which sees your searches and your internet address, like any website you visit.', ...more];
}
