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

interface Step { keys: string[]; undo: Undo }
let open: { id: number; kind: string; all: Map<string, unknown>; steps: Step[] } | null = null;

interface Words<T> {
	/** Gets everything the message is about, each thing once. */
	say: (all: T[]) => Details & { text: string };
	/** False once something else has settled it, such as saving the picture again. The message is then no longer about it. */
	still: (one: T) => boolean;
	done?: string;
}

/**
 * Says what was changed and offers the way back. While that message is there, one more change of the same kind is counted
 * with it, and Undo takes all of them back.
 */
export function offerUndo<T>(kind: string, changed: T[], keyOf: (one: T) => string, undo: Undo, { say, still, done = t('job.putBack') }: Words<T>): void {
	const before = open?.kind === kind && messages.holds(open.id) ? open : null;
	const all = new Map([...((before?.all ?? new Map()) as Map<string, T>), ...changed.map((one) => [keyOf(one), one] as const)]);
	const steps = [...(before?.steps ?? []), { keys: changed.map(keyOf), undo }];
	const { text, ...details } = say([...all.values()]);
	const run = () => putBack(steps.filter((s) => s.keys.some((key) => all.has(key))).map((s) => s.undo), done);
	const id = toast(text, { label: t('all.undo'), run }, {
		...details,
		still() {
			for (const [key, one] of all) if (!still(one)) all.delete(key);
			return all.size > 0 && say([...all.values()]);
		}
	});
	open = { id, kind, all, steps };
}
