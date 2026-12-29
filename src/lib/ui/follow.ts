import { t } from '../i18n/index.svelte.ts';
import { followName, follows } from '../data/follows.svelte.ts';
import { OK } from '../data/db.ts';
import type { Follow } from '../data/model.ts';
import { instanceOf } from '../instance.ts';
import { Router } from '../native/index.ts';
import { notSaved } from './pin-actions.ts';
import { toast } from './toast.svelte.ts';
import { offerUndo } from './undo.ts';

const running = new Set<string>();

/** Where it belongs in the list now: after the last one that was before it in `order`. New things go to the top. */
function placeIn(order: Follow[], key: string): number {
	const above = order.slice(0, Math.max(0, order.findIndex((f) => f.key === key)));
	const last = above.findLast((f) => follows.isFollowed(f.key));
	return last ? follows.list.findIndex((f) => f.key === last.key) + 1 : 0;
}

/** An instance can only search, so it has nothing from people and boards. */
const isPaused = async (f: Follow) => f.kind !== 'topic' && instanceOf((await Router.getRoute().catch(() => null))?.config) !== null;

/**
 * The one way to follow and to unfollow, for every screen. False when it failed. `tell`: also say that it was followed.
 * `order`: the list on the screen, if it still has what was unfollowed. Coming back, it gets its old place there.
 */
export async function toggleFollow(follow: Follow, tell = true, order = follows.list): Promise<boolean> {
	const { key } = follow;
	// A second tap before the first one is stored.
	if (running.has(key)) return false;
	running.add(key);
	const on = !follows.isFollowed(key);
	const r = await follows.toggle(follow, placeIn(order, key)).finally(() => running.delete(key));
	if (!r.ok) {
		toast(on ? notSaved(r) : t(r.reason === 'full' ? 'fail.notChangedFull' : 'fail.notChanged'));
	} else if (on) {
		if (tell) toast(t((await isPaused(follow)) ? 'follow.startedPaused' : 'follow.started', { name: followName(follow) }), undefined, { still: () => follows.isFollowed(key) });
	} else {
		// It may be back already: unfollowed twice, it is in the message once and has two of these.
		offerUndo('follow', [follow], (f) => f.key, async () => (follows.isFollowed(key) ? OK : follows.toggle(follow, placeIn(order, key))), {
			say: (all) => ({ text: all.length === 1 ? t('follow.stopped', { name: followName(all[0]) }) : t('follow.stoppedMany', { count: all.length }) }),
			still: (f) => !follows.isFollowed(f.key)
		});
	}
	return r.ok;
}
