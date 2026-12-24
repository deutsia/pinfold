import { t } from '../i18n/index.svelte.ts';
import type { Pin } from '../api/types.ts';
import { settings } from '../data/settings.svelte.ts';
import { codeOf, Player, Router } from '../native/index.ts';
import { describe } from '../ui/failure.ts';
import { pinName } from '../ui/pin-info.ts';

export interface PlayProblem { text: string; retry: boolean; instance: boolean }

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
		if (codeOf(e) !== 'NOT_ON_ROUTE') return { text: t('pin.videoFailed'), retry: true, instance: false };
		// The player refuses in the same way when the instance setting is damaged.
		const route = await Router.getRoute().catch(() => null);
		const text = route && !route.config ? describe('route-blocked').title : t('pin.videoInstance');
		return { text, retry: false, instance: true };
	}
}
