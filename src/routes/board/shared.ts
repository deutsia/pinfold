import { toast, nativeText, notSaved } from '$lib/ui/index.ts';
import type { ApiError, PersonRef } from '$lib/api/types.ts';
import { follows } from '$lib/data/follows.svelte.ts';
import { hidden } from '$lib/data/hidden.svelte.ts';
import type { Follow } from '$lib/data/model.ts';
import type { FullPagedList, Snapshot } from '$lib/list/index.ts';
import { codeOf, Device, Router } from '$lib/native/index.ts';

const plain = new Intl.NumberFormat('en');
const short = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

/** "1 pin", "588 pins", "774.8K pins" */
export const amount = (n: number, one: string) => `${(n < 10_000 ? plain : short).format(n)} ${one}${n === 1 ? '' : 's'}`;

/** Pinterest answers 401 or 412 for what it shows only to people with an account. */
export const needsAccount = (e: ApiError | null) => e?.kind === 'refused' && (e.status === 401 || e.status === 412);

/** A list that was still loading, or had only failed, is replaced by one that can go on. */
export function renewed<T extends { id: string }>(
	list: FullPagedList<T>,
	make: (initial: Snapshot<T> | null) => FullPagedList<T>
): FullPagedList<T> {
	const busy = list.phase === 'first' || list.phase === 'more' || list.refreshing;
	if (!busy && !(list.items.length === 0 && (list.error || list.moreError))) return list;
	const kept = list.items.length > 0 ? list.snapshot(0, null) : null;
	list.dispose();
	return make(kept);
}

export async function toggleFollow(follow: Follow): Promise<void> {
	const first = !follows.list.some((f) => f.kind !== 'topic');
	const adding = !follows.isFollowed(follow.key);
	const r = await follows.toggle(follow);
	if (!r.ok) toast(adding ? notSaved(r) : 'Not changed. The phone could not store it.');
	else if (adding && first) toast('Following is kept on this phone. They are not told.');
}

export async function hideEverything(person: PersonRef): Promise<void> {
	const r = await hidden.hidePerson(person);
	if (!r.ok) toast('Not hidden. The phone could not store it.');
}

export async function shareAddress(...parts: string[]): Promise<void> {
	const text = `https://www.pinterest.com/${parts.map((p) => `${encodeURIComponent(p)}/`).join('')}`;
	try {
		await Device.shareText({ text });
	} catch (e) {
		if (codeOf(e) === 'CANCELLED') return;
		toast(nativeText(e, (await Router.getRoute().catch(() => null))?.config));
	}
}
