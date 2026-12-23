import { expect, test } from 'vitest';
import { mergePin, onlyPicture, picturesOf, stills } from '../../src/lib/pin/merge.ts';
import type { ImageSet, Pin } from '../../src/lib/api/types.ts';

const ref = (w: number, name = 'a.jpg') => ({ url: `https://i.pinimg.com/${w}x/${name}`, w, h: w });
const set = (...sizes: ReturnType<typeof ref>[]): ImageSet => ({ sizes, original: null });
const pin = (change: Partial<Pin> = {}): Pin => ({
	id: '1', title: '', description: '', alt: '', image: set(ref(236)), slides: [], gif: null, video: null, color: '#112233',
	link: null, board: null, author: null, createdAt: null, aiMarked: false, shopping: false, tags: [], ...change
});

test('the answer adds to what the tile had and never takes anything away', () => {
	const first = pin({ title: 'From the tile', link: 'https://example.com/', image: set(ref(236), ref(474)) });
	const original = ref(2000);
	const more = pin({ id: '2', description: 'More', color: '#ffffff', image: { sizes: [ref(474), ref(736)], original } });
	const merged = mergePin(first, more);
	expect(merged).toMatchObject({ id: '1', title: 'From the tile', description: 'More', link: 'https://example.com/', color: '#112233' });
	expect(merged.image).toEqual({ sizes: [ref(236), ref(474), ref(736)], original });
});

test('another picture under the same id does not replace the one that was tapped, unless that one is missing', () => {
	const more = pin({ image: set(ref(736, 'other.jpg')) });
	expect(mergePin(pin(), more).image).toEqual(set(ref(236)));
	const empty = pin({ image: set({ url: '', w: 0, h: 0 }) });
	expect(mergePin(empty, more).image).toEqual(more.image);
});

test('an mp4 is not replaced by a stream, and a video that was known does not go away', () => {
	const mp4 = { url: 'https://v1.pinimg.com/a.mp4', type: 'mp4' as const, durationMs: 1, w: 1, h: 1 };
	const hls = { ...mp4, url: 'https://v1.pinimg.com/a.m3u8', type: 'hls' as const };
	expect(mergePin(pin({ video: mp4 }), pin({ video: hls })).video).toEqual(mp4);
	expect(mergePin(pin({ video: hls }), pin({ video: mp4 })).video).toEqual(mp4);
	expect(mergePin(pin({ video: hls }), pin()).video).toEqual(hls);
});

test('several pictures: the cover stays the merged one, and one of them can be taken alone', () => {
	const several = pin({ slides: [set(ref(474)), set(ref(474, 'b.jpg'))], gif: ref(100, 'x.gif') });
	const merged = mergePin(pin(), several);
	expect(picturesOf(merged)).toHaveLength(2);
	expect(merged.slides[0]).toBe(merged.image);
	expect(onlyPicture(merged, 1)).toMatchObject({ image: set(ref(474, 'b.jpg')), slides: [], gif: null });
	const single = pin();
	expect(onlyPicture(single, 0)).toBe(single);
	expect(picturesOf(single)).toEqual([single.image]);
});

test('stills leaves out moving files', () => {
	expect(stills({ sizes: [ref(236), ref(400, 'a.gif')], original: ref(400, 'a.gif') })).toEqual(set(ref(236)));
});
