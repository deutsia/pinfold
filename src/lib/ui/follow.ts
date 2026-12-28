import { t } from '../i18n/index.svelte.ts';
import { followName, follows } from '../data/follows.svelte.ts';
import type { Follow } from '../data/model.ts';
import { notSaved } from './pin-actions.ts';
import { toast } from './toast.svelte.ts';
import { offerUndo } from './undo.ts';

/** Where in the list something stood before it was unfollowed. Following it again puts it back there. */
const places = new Map<string, number>();
const running = new Set<string>();

/** The one way to follow and to unfollow, for every screen. `tell`: also say that it was followed. False when it failed. */
export async function toggleFollow(follow: Follow, tell = true): Promise<boolean> {
	const { key } = follow;
	// A second tap before the first one is stored.
	if (running.has(key)) return false;
	running.add(key);
	const at = follows.list.findIndex((f) => f.key === key);
	const on = at < 0;
	const r = await follows.toggle(follow, places.get(key)).finally(() => running.delete(key));
	if (!r.ok) {
		toast(on ? notSaved(r) : t(r.reason === 'full' ? 'fail.notChangedFull' : 'fail.notChanged'));
	} else if (on) {
		if (tell) toast(t('follow.started', { name: followName(follow) }), undefined, { still: () => follows.isFollowed(key) });
	} else {
		places.set(key, at);
		offerUndo('follow', [follow], (f) => f.key, () => follows.toggle(follow, at), {
			say: (all) => ({ text: all.length === 1 ? t('follow.stopped', { name: followName(all[0]) }) : t('follow.stoppedMany', { count: all.length }) }),
			still: (f) => !follows.isFollowed(f.key)
		});
	}
	return r.ok;
}
