/** At most this many pictures load at the same time. */
export const PARALLEL = 6;

interface Job { node: Element; start: () => void }
const waiting = new Set<Job>();
let running = 0;
let planned = false;

function distance(node: Element): number {
	const { top, bottom } = node.getBoundingClientRect();
	return bottom < 0 ? -bottom : Math.max(0, top - innerHeight);
}

function next() {
	planned = false;
	while (running < PARALLEL && waiting.size > 0) {
		let best: Job | undefined;
		let least = Infinity;
		for (const job of waiting) {
			const d = distance(job.node);
			if (d < least) [best, least] = [job, d];
		}
		if (!best) return;
		waiting.delete(best);
		running++;
		best.start();
	}
}

/** Calls `start` when it is this picture's turn, what is on the screen first. The result gives the place back. */
export function takeTurn(node: Element, start: () => void): () => void {
	let has = false;
	let ended = false;
	const job: Job = { node, start: () => ((has = true), start()) };
	waiting.add(job);
	const plan = () => {
		if (planned) return;
		planned = true;
		queueMicrotask(next);
	};
	plan();
	return () => {
		if (ended) return;
		ended = true;
		waiting.delete(job);
		if (has) {
			running--;
			plan();
		}
	};
}

type Observed = (near: boolean) => void;
const observers = new WeakMap<Element | Document, { io: IntersectionObserver; calls: WeakMap<Element, Observed> }>();

export function scrollRoot(node: Element): HTMLElement | null {
	for (let el = node.parentElement; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
		if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
	}
	return null;
}

/** Tells when `node` comes within one screen of what is visible, and when it leaves again. */
export function watchNear(node: Element, call: Observed): () => void {
	if (typeof IntersectionObserver === 'undefined') {
		call(true);
		return () => {};
	}
	const root = scrollRoot(node);
	let entry = observers.get(root ?? document);
	if (!entry) {
		const calls = new WeakMap<Element, Observed>();
		const io = new IntersectionObserver((list) => list.forEach((e) => calls.get(e.target)?.(e.isIntersecting)), {
			root,
			rootMargin: '100% 0px'
		});
		entry = { io, calls };
		observers.set(root ?? document, entry);
	}
	const { io, calls } = entry;
	calls.set(node, call);
	io.observe(node);
	return () => {
		calls.delete(node);
		io.unobserve(node);
	};
}

const loaded = new Set<string>();
/** Pictures that were shown before appear without the fade. */
export const seenBefore = (url: string) => loaded.has(url);
export function markSeen(url: string): void {
	loaded.add(url);
	if (loaded.size > 2000) for (const old of loaded) {
		loaded.delete(old);
		if (loaded.size <= 1500) break;
	}
}
