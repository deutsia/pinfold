import { expect, test } from 'vitest';
import type { Pin } from '../../src/lib/api/types.ts';
import { parseImportField, parseIncoming } from '../../src/lib/data/legacy.ts';
import { readShareLink, shareLink } from '../../src/lib/data/share-link.ts';

const HASH = 'aabbcc00112233445566778899aabbcc';
const pin = (id: string, file = `aa/bb/cc/${HASH}.jpg`, w = 236, h = 354): Pin => ({
	id, title: '', description: '', alt: '', slides: [], gif: null, video: null, color: '#808080', link: null, board: null,
	author: null, createdAt: null, aiMarked: false, shopping: false, tags: [],
	image: { sizes: [{ url: `https://i.pinimg.com/236x/${file}`, w, h }], original: null }
});

test('a link gives back name, order, ids, and the pictures Pinterest cannot be asked for', () => {
	const link = shareLink('Küche 🌿', [pin('925056443165123456'), pin('e1_abcdefghijklmnop'), pin('7')])!;
	expect(link.left).toBe(0);
	const share = readShareLink(`Look: ${link.url} nice`)!;
	expect(share.name).toBe('Küche 🌿');
	expect(share.ids).toEqual(['925056443165123456', `img_${HASH}`, '7']);
	expect(share.pictures[0].image.sizes[0]).toEqual({ url: `https://i.pinimg.com/236x/aa/bb/cc/${HASH}.jpg`, w: 236, h: 354 });
	expect(readShareLink(link.url.replace('https://www.deutsia.com/pinfold/#', 'pinfold://c/'))).toEqual(share);
	expect(readShareLink(link.url.replace('www.', ''))).toEqual(share);
	expect(parseIncoming(link.url)).toMatchObject({ kind: 'legacy-share', share: { name: 'Küche 🌿', skipped: 0 } });
	expect(parseImportField(link.url)?.kind).toBe('legacy-share');
});

test('what no link can carry is counted, and a collection that is too big gets no link', () => {
	expect(shareLink('a', [pin('1'), pin('old_0123456789abcdef', 'x/y.jpg')])?.left).toBe(1);
	expect(shareLink('a', [pin('old_0123456789abcdef', 'x/y.jpg')])).toBeNull();
	expect(shareLink('a', Array.from({ length: 100 }, () => pin('e1_abcdefghijklmnop')))).not.toBeNull();
	expect(shareLink('a', Array.from({ length: 400 }, () => pin('e1_abcdefghijklmnop')))).toBeNull();
});

test('damaged links and other addresses are nothing', () => {
	const { url } = shareLink('Kitchen', [pin('925056443165123456')])!;
	for (const bad of [url.slice(0, -4), url.replace('www.deutsia.com', 'example.com'), 'https://deutsia.com/pinfold/#AAAA', 'https://deutsia.com/pinfold/'])
		expect(readShareLink(bad)).toBeNull();
});
