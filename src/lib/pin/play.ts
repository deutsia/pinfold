import type { Pin } from '../api/types.ts';
import { settings } from '../data/settings.svelte.ts';
import { codeOf, Player, Router } from '../native/index.ts';
import { describe } from '../ui/failure.ts';
import { pinName } from '../ui/pin-info.ts';

export interface PlayProblem { text: string; retry: boolean; connection: boolean }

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
		if (codeOf(e) !== 'NOT_ON_ROUTE') return { text: 'This video did not load.', retry: true, connection: false };
		// The player refuses in the same way when no connection is chosen at all.
		const route = await Router.getRoute().catch(() => null);
		const text = route && !route.config ? describe('route-blocked').short : 'This connection cannot play video.';
		return { text, retry: false, connection: true };
	}
}
