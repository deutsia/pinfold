import { t } from '../i18n/index.svelte.ts';
import type { Pin } from '../api/types.ts';
import { settings } from '../data/settings.svelte.ts';
import { codeOf, Player, Router } from '../native/index.ts';
import { describe } from '../ui/failure.ts';
import { pinName } from '../ui/pin-info.ts';

/** `settings`: the words on a button that leads to the instance settings. */
export interface PlayProblem { text: string; retry: boolean; settings: string | null }

/** Opens the player. The result says why nothing was played, or is null. */
export async function playVideo(pin: Pin): Promise<PlayProblem | null> {
	if (!pin.video) return null;
	const { url, type, w, h } = pin.video;
	try {
		await Player.play({
			url, type, w, h, title: pin.title.trim() || pinName(pin), loop: settings.current.loopShort, muted: false
		});
		return null;
	} catch (e) {
		if (codeOf(e) !== 'NOT_ON_ROUTE') return { text: t('pin.videoFailed'), retry: true, settings: null };
		// The player refuses in the same way when the instance setting is damaged.
		const route = await Router.getRoute().catch(() => null);
		if (route && !route.config) return { text: describe('route-blocked').title, retry: false, settings: t('fail.choose') };
		return { text: t('pin.videoInstance'), retry: false, settings: t('fail.instanceSettings') };
	}
}
