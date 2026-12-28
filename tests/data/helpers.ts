import { vi } from 'vitest';
import type { Pin } from '../../src/lib/api/types.ts';
import type { FakeSeed } from '../../src/lib/native/fake/index.ts';
import type { Op } from '../../src/lib/native/index.ts';

const holder = globalThis as { __pinfoldSeed?: FakeSeed };

/** A fresh start of the app: new module state on top of the given store content. */
export async function boot(seed: FakeSeed = {}) {
	holder.__pinfoldSeed = seed;
	vi.resetModules();
	const [native, fake, load, library, follows, hidden, history, searches, settings, feed, migrate, backup, legacy] =
		await Promise.all([
			import('../../src/lib/native/index.ts'),
			import('../../src/lib/native/fake/index.ts'),
			import('../../src/lib/data/load.ts'),
			import('../../src/lib/data/library.svelte.ts'),
			import('../../src/lib/data/follows.svelte.ts'),
			import('../../src/lib/data/hidden.svelte.ts'),
			import('../../src/lib/data/history.svelte.ts'),
			import('../../src/lib/data/searches.svelte.ts'),
			import('../../src/lib/data/settings.svelte.ts'),
			import('../../src/lib/data/feed-cache.ts'),
			import('../../src/lib/data/migrate.ts'),
			import('../../src/lib/data/backup.ts'),
			import('../../src/lib/data/legacy.ts')
		]);
	const { fakes } = fake;
	return {
		...native, fakes, loadData: load.loadData, library: library.library, savedAt: library.savedAt, putBack: library.putBack,
		follows: follows.follows, followKit: follows, hidden: hidden.hidden, history: history.history,
		searches: searches.searches, settings: settings.settings, feed, migrate, backup, legacy,
		/** Everything on disk. */
		saved: (): Op[] =>
			Object.entries(fakes.store.dump()).flatMap(([ns, rows]) =>
				Object.entries(rows).map(([k, v]) => ({ ns: ns as Op['ns'], k, v }))
			),
		restart: async function () {
			const { config, blocked } = await native.Router.getRoute();
			const next = await boot({ store: this.saved(), route: { config, blocked } });
			await next.loadData();
			return next;
		}
	};
}
export type App = Awaited<ReturnType<typeof boot>>;

export async function started(seed: FakeSeed = {}): Promise<App> {
	const app = await boot(seed);
	await app.loadData();
	return app;
}

export const hex = (n: number) => n.toString(16).padStart(32, '0');
export const pinUrl = (n: number, size = '736x') => {
	const h = hex(n);
	return `https://i.pinimg.com/${size}/${h.slice(0, 2)}/${h.slice(2, 4)}/${h.slice(4, 6)}/${h}.jpg`;
};

export const pin = (n: number, more: Partial<Pin> = {}): Pin => ({
	id: String(1000 + n),
	title: `Pin ${n}`, description: '', alt: '',
	image: { sizes: [{ url: pinUrl(n, '236x'), w: 236, h: 300 }, { url: pinUrl(n), w: 736, h: 936 }], original: null },
	slides: [], gif: null, video: null, color: '#aabbcc', link: null, board: null,
	author: { username: `user${n}`, name: `User ${n}`, avatar: null },
	createdAt: null, aiMarked: false, shopping: false, tags: [],
	...more
});

/** localStorage as the old app left it. */
export function oldStorage(values: Record<string, unknown> = {}) {
	const map = new Map(Object.entries(values).map(([k, v]) => [`pinfold-${k}`, typeof v === 'string' ? v : JSON.stringify(v)]));
	const calls = { fail: false };
	vi.stubGlobal('localStorage', {
		getItem(k: string) {
			if (calls.fail) throw new Error('SecurityError');
			return map.get(k) ?? null;
		},
		setItem: (k: string, v: string) => void map.set(k, v),
		removeItem: (k: string) => void map.delete(k)
	});
	return { map, calls, keys: () => [...map.keys()].map((k) => k.slice('pinfold-'.length)).sort() };
}

export const oldImages = (n: number, wrap: (url: string) => string = (u) => u) => ({
	original: wrap(pinUrl(n, 'originals')), '736x': wrap(pinUrl(n)), '236x': wrap(pinUrl(n, '236x'))
});
/** A pin as versions up to 0.1.x stored it. */
export const oldPin = (n: number, more: object = {}) => ({
	id: String(1000 + n),
	description: `About ${n}`, title: `Pin ${n}`, images: oldImages(n), carouselImages: [] as object[],
	link: 'https://example.com/a', boardId: '55', boardName: 'Nice things', boardUrl: `/user${n}/nice-things/`,
	pinner: { username: `user${n}`, fullName: `User ${n}`, avatarUrl: `https://i.pinimg.com/30x30_RS/a${n}.jpg` },
	dominantColor: '#A1B2C3', createdAt: 'Tue, 01 Dec 2025 10:00:00 +0000',
	...more
});
export const oldCollage = (id: string, name: string, pins: unknown, day = 1) => ({
	id, name, coverColor: '#6366f1', pins,
	createdAt: `2026-03-0${day}T10:00:00.000Z`, updatedAt: `2026-03-0${day}T12:00:00.000Z`
});
