import { ApiError, type FailureKind, type Page, type Pin } from '../../../src/lib/api/types.ts';

const RATIOS = [1.5, 1.25, 1, 1.78, 1.4, 1.2, 0.75, 1.5, 1.33, 2.6, 1.1, 0.5];
const COLORS = ['#d9d3b8', '#f0d9c4', '#efe6d8', '#cfdde2', '#f3ebc4', '#d8cfe3', '#d4e2dc', '#eccfc9'];
const TITLES = ['Hills after rain', 'Tulips in a stoneware jug', 'Cup from above', 'Three towers', 'Yellow tulips', 'Evening ridge', 'Green cup', 'Red roofs'];

export function samplePin(n: number, change: Partial<Pin> = {}): Pin {
	const ratio = RATIOS[(n * 5 + Math.floor(n / 12)) % RATIOS.length];
	const file = `aa/bb/cc/sample${n}.jpg`;
	const size = (w: number) => ({ url: `https://i.pinimg.com/${w}x/${file}`, w, h: Math.round(w * ratio) });
	return {
		id: String(700_000_000_000 + n),
		title: TITLES[n % TITLES.length],
		description: '',
		alt: `${TITLES[n % TITLES.length]}, number ${n + 1}`,
		image: { sizes: [size(236), size(474), size(736)], original: null },
		slides: [],
		gif: null,
		video: n % 11 === 3 ? { url: 'https://v1.pinimg.com/videos/a.m3u8', type: 'hls', durationMs: 17_000 + n * 1000, w: 720, h: 1280 } : null,
		color: COLORS[n % COLORS.length],
		link: 'https://example.com/tulips?utm_source=pin',
		board: { id: '1', name: 'Spring table', username: 'alder', slug: 'spring-table' },
		author: { username: n % 5 === 0 ? 'alder' : 'birch', name: n % 5 === 0 ? 'Studio Alder' : 'Birch', avatar: null },
		createdAt: null,
		aiMarked: false,
		shopping: false,
		tags: [],
		...change
	};
}

export interface Script {
	total: number;
	page: number;
	/** Page number (from 1) that fails the first time. */
	failAt?: number;
	kind?: FailureKind;
	/** Each page repeats the last items of the one before. */
	overlap?: number;
	delay?: number;
}

export function sampleLoader({ total, page, failAt = 0, kind = 'timeout', overlap = 0, delay = 0 }: Script) {
	let failed = false;
	const calls: number[] = [];
	const load = async (cursor: string | null, signal: AbortSignal): Promise<Page<Pin>> => {
		const n = cursor === null ? 1 : Number(cursor);
		calls.push(n);
		if (delay) await new Promise((go) => setTimeout(go, delay));
		if (signal.aborted) throw new ApiError('cancelled');
		if (n === failAt && !failed) {
			failed = true;
			throw new ApiError(kind);
		}
		const from = Math.max(0, (n - 1) * page - overlap);
		const to = Math.min(total, n * page);
		return { items: Array.from({ length: to - from }, (_, i) => samplePin(from + i)), next: to < total ? String(n + 1) : null };
	};
	return { load, calls };
}
