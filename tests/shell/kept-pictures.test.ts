// @vitest-environment jsdom
import { beforeEach, expect, test } from 'vitest';
import { keepAgain, keepPictures } from '../../src/lib/app/kept-pictures.ts';
import { library } from '../../src/lib/data/library.svelte.ts';
import { fakes } from '../../src/lib/native/fake/index.ts';
import { samplePin } from '../ui/kit/data.ts';

beforeEach(() => fakes.reset());
const asked = () => fakes.router.kept.splice(0).map(({ urls, all }) => [urls.map((u) => /sample(\d+)/.exec(u)?.[1]), all]);

test('copies: all at the start, then only what is new, and everything again when the way out may be open', async () => {
	await library.save(samplePin(1));
	await library.save(samplePin(2));
	keepPictures();
	expect(asked()).toEqual([[['2', '1'], true]]);
	keepPictures();
	expect(asked()).toEqual([]);
	await library.save(samplePin(3));
	keepPictures();
	expect(asked()).toEqual([[['3'], false]]);
	// The copy of a removed picture stays until the next start, for Undo.
	await library.remove([samplePin(1).id]);
	keepPictures();
	expect(asked()).toEqual([]);
	keepAgain();
	expect(asked()).toEqual([[['3', '2'], false]]);
});
