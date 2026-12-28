import type { Pin } from '../../src/lib/api/types.ts';
import type { Settings } from '../../src/lib/data/model.ts';
import type { FakeSeed } from '../../src/lib/native/fake/control.ts';

const RATIOS = [1.5, 1.25, 1, 1.78, 1.4, 1.2, 0.75, 1.5, 1.33, 2.6, 1.1, 0.5];
const COLORS = ['#d9d3b8', '#f0d9c4', '#efe6d8', '#cfdde2', '#f3ebc4', '#d8cfe3', '#d4e2dc', '#eccfc9'];
const TITLES = ['Hills after rain', 'Tulips in a stoneware jug', 'Cup from above', 'Three towers', 'Yellow tulips', 'Evening ridge', 'Green cup', 'Red roofs'];

/** Pictures that drawnPictures() in tests/ui/art.ts knows how to draw. */
export function samplePin(n: number, change: Partial<Pin> = {}): Pin {
	const ratio = RATIOS[(n * 5 + Math.floor(n / 12)) % RATIOS.length];
	const size = (w: number) => ({ url: `https://i.pinimg.com/${w}x/aa/bb/cc/sample${n}.jpg`, w, h: Math.round(w * ratio) });
	return {
		id: String(700_000_000_000 + n),
		title: TITLES[n % TITLES.length],
		description: '',
		alt: `${TITLES[n % TITLES.length]}, number ${n + 1}`,
		image: { sizes: [size(236), size(474), size(736)], original: null },
		slides: [], gif: null, video: null,
		color: COLORS[n % COLORS.length],
		link: null, board: null,
		author: { username: 'birch', name: 'Birch', avatar: null },
		createdAt: null, aiMarked: false, shopping: false, tags: [],
		...change
	};
}

export const T0 = 1_790_000_000_000;

export interface SeedPlan {
	pins?: number;
	/** Name, then the numbers of its sample pins. The first one was changed last. */
	collections?: [name: string, pins: number[]][];
	/** Sample pin and when it was viewed. */
	viewed?: [pin: number, at: number][];
	settings?: Partial<Settings>;
	change?: (n: number) => Partial<Pin>;
	/** With a Binternet instance on. */
	instance?: boolean;
	/** When a sample pin was saved, if not all at once. */
	saved?: (n: number) => number;
}

export const idOf = (n: number) => samplePin(n).id;
export const collectionKey = (i: number) => `collection-${i + 1}`;

export function seedOf({ pins = 0, collections = [], viewed = [], settings = {}, change = () => ({}), saved = (n) => T0 - n, instance = false }: SeedPlan): FakeSeed {
	const row = (order: number, value: unknown) => JSON.stringify({ order, value });
	return {
		...(instance ? { route: { config: { mode: 'instance' as const, base: 'https://pins.example.org', images: 'query' as const } } } : {}),
		store: [
			...Array.from({ length: pins }, (_, i) => ({ ns: 'pin' as const, k: idOf(i), v: row(saved(i), samplePin(i, change(i))) })),
			...collections.map(([name, numbers], i) => ({
				ns: 'collection' as const,
				k: collectionKey(i),
				v: row(T0 - i, { id: collectionKey(i), name, pinIds: numbers.map(idOf), createdAt: T0 - i, updatedAt: T0 - i })
			})),
			...viewed.map(([n, at]) => ({ ns: 'history' as const, k: idOf(n), v: row(at, samplePin(n)) })),
			...Object.entries(settings).map(([k, v]) => ({ ns: 'setting' as const, k, v: JSON.stringify(v) }))
		]
	};
}
export const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

export const mockLibrary: SeedPlan = {
	pins: 248,
	collections: [
		['Kitchen', [1, 2, 6, ...range(20, 48)]],
		['Film posters', [5, 0, 7, ...range(50, 111)]],
		['Balcony', [4, 5, 3, ...range(120, 129)]],
		['Ideas for the long wall in the hallway upstairs', [6]],
		['Nothing yet', []]
	]
};
