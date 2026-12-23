import type { Pin } from '../../src/lib/api/types.ts';

export function samplePin(change: Partial<Pin> = {}): Pin {
	const size = (w: number) => ({ url: `https://i.pinimg.com/${w}x/aa/bb/cc/sample1.jpg`, w, h: Math.round(w * 1.2) });
	return {
		id: 'e1_sample_pin_0001',
		title: 'Tulips in a stoneware jug',
		description: '',
		alt: 'Five tulips in a brown jug',
		image: { sizes: [size(236), size(474), size(736)], original: size(1500) },
		slides: [],
		gif: null,
		video: null,
		color: '#f0d9c4',
		link: 'https://www.example.com/tulips?id=7&utm_source=pin',
		board: { id: '77', name: 'Spring table', username: 'alder', slug: 'spring-table' },
		author: { username: 'alder', name: 'Studio Alder', avatar: null },
		createdAt: null,
		aiMarked: false,
		shopping: false,
		tags: ['tulips', 'stoneware'],
		...change
	};
}
