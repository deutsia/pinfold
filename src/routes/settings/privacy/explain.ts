// Every sentence here describes what android/.../net/ does. tests/settings/explain.test.ts compares both.
import { instanceOf, netOf, shortHost, WHY_ASK } from '$lib/instance.ts';
import type { RouteState } from '$lib/native/index.ts';

/** The note at the top of the privacy screen. */
export function howItWorks(
	{ config, blocked }: Pick<RouteState, 'config' | 'blocked'>,
	{ asYouType, follows }: { asYouType: boolean; follows: number }
): string[] {
	if (!config) return [WHY_ASK[blocked ?? 'damaged'], 'Pictures load again once you pick an instance, or go on without one.'];
	const base = instanceOf(config);
	if (base) {
		return [
			`Searches and pictures go through ${shortHost(base)}.`,
			netOf(base) === 'web'
				? 'Whoever runs it can see your searches and your internet address.'
				: 'Whoever runs it can see your searches, but not your internet address.',
			"If it doesn't answer, Pinfold won't switch to Pinterest by itself."
		];
	}
	const more: string[] = [];
	if (follows > 0) more.push('Home gets new pictures of what you follow from there, too.');
	if (asYouType) more.push('With suggestions on, it also gets the words you are typing.');
	return ['Pictures come straight from Pinterest. Like any website, it can see your internet address and what you search for.', ...more];
}
