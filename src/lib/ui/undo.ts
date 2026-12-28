import { sentences, t } from '../i18n/index.svelte.ts';
import type { SaveResult } from '../data/model.ts';
import { messages, toast, type Details } from './toast.svelte.ts';

export type Undo = () => Promise<SaveResult>;

/** Takes back changes, the last one first. What could not be put back can be tried again. */
async function putBack(undos: Undo[], done: string): Promise<void> {
	const left: Undo[] = [];
	let problem: SaveResult | null = null;
	for (const undo of undos.toReversed()) {
		const r: SaveResult = problem ?? (await undo());
		if (r.ok) continue;
		problem = r;
		left.unshift(undo);
	}
	if (!problem) return void toast(done);
	const why = t(!problem.ok && problem.reason === 'full' ? 'job.storageFull' : 'job.retry');
	toast(sentences(t('job.notPutBack'), why), { label: t('all.tryAgain'), run: () => putBack(left, done) });
}

let open: { id: number; kind: string; all: Map<string, unknown>; undos: Undo[] } | null = null;

/**
 * Says what was changed and offers the way back. While that message is there, one more change of the same kind is counted
 * with it, and Undo takes all of them back. `say` gets everything the message is about, each thing once by its `keyOf`.
 */
export function offerUndo<T>(
	kind: string,
	changed: T[],
	keyOf: (one: T) => string,
	undo: Undo,
	say: (all: T[]) => Details & { text: string },
	done = t('job.putBack')
): void {
	const before = open && open.kind === kind && open.id === messages.waiting?.id ? open : null;
	const all = new Map([...((before?.all ?? new Map()) as Map<string, T>), ...changed.map((one) => [keyOf(one), one] as const)]);
	const undos = [...(before?.undos ?? []), undo];
	const { text, ...details } = say([...all.values()]);
	const id = toast(text, { label: t('all.undo'), run: () => putBack(undos, done) }, details);
	open = { id, kind, all, undos };
}
