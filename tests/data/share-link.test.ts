// @vitest-environment node
import { expect, test } from 'vitest';
import { parseIncoming } from '../../src/lib/data/legacy.ts';
import { mentionsShare, pack, shareAddress, shareKeyIn, shareLink, unpack } from '../../src/lib/data/share-link.ts';

const TEXT = JSON.stringify({ name: 'Küche 🌿', pins: Array.from({ length: 400 }, (_, i) => ({ id: i })) });

test('what goes in comes out, and the same content has the same link', async () => {
	const one = await pack(TEXT);
	const two = await pack(TEXT);
	expect(one.key).toMatch(/^[\w-]{22}$/);
	expect(two.key).toBe(one.key);
	expect((await pack(`${TEXT} `)).key).not.toBe(one.key);
	expect(await unpack(one.key, two.body, 100_000)).toBe(TEXT);
	expect(one.body.length).toBeLessThan(TEXT.length);
});

test('the address does not give the key away, and only the right key opens it', async () => {
	const { key, body } = await pack(TEXT);
	const address = await shareAddress(key);
	expect(address).toMatch(/^https:\/\/pinfold\.deutsia\.com\/s\/[\w-]{22}$/);
	expect(address).not.toContain(key);
	await expect(unpack(`A${key.slice(1)}` === key ? `B${key.slice(1)}` : `A${key.slice(1)}`, body, 100_000)).rejects.toThrow();
	await expect(unpack(key, body.slice(0, -8), 100_000)).rejects.toThrow();
	await expect(unpack(key, body, 100)).rejects.toThrow('too large');
});

test('links are found in a text, and nothing else is', async () => {
	const { key } = await pack('x');
	expect(shareKeyIn(`Look: ${shareLink(key)} nice`)).toBe(key);
	expect(shareKeyIn(`pinfold://c/${key}`)).toBe(key);
	expect(parseIncoming(shareLink(key))).toEqual({ kind: 'shared', key });
	for (const start of ['', 'http://', 'https://www.', 'www.', 'Look: ', '(']) expect(shareKeyIn(`${start}pinfold.deutsia.com/#${key}`)).toBe(key);
	for (const bad of [`evilpinfold.deutsia.com/#${key}`, `https://evil.example/pinfold.deutsia.com/#${key}`]) expect(shareKeyIn(bad)).toBeNull();
	for (const damaged of [`pinfold.deutsia.com/#${key.slice(1)}`, `pinfold.deutsia.com/#${key}_`, `Pinfold.deutsia.com/%23${key}`, `pinfold://c/${key}a`]) {
		expect(shareKeyIn(damaged)).toBeNull();
		expect(mentionsShare(`Look ${damaged}`)).toBe(true);
	}
	for (const bad of [`https://pinfold.deutsia.com/#${key.slice(1)}`, `https://pinfold.deutsia.com/#${key}a`, `https://evil.example/#${key}`]) expect(shareKeyIn(bad)).toBeNull();
});
