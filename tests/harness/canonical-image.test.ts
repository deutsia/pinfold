import { expect, test } from 'vitest';
import { canonicalImageUrl, mediaUrl } from '../../src/lib/api/urls.ts';

const URL_736 = 'https://i.pinimg.com/736x/ab/cd/ef/abcdef.jpg';
const ONION = 'http://abcdefghijklmnop.onion';

test.each([
	URL_736,
	'http://i.pinimg.com/736x/ab/cd/ef/abcdef.jpg',
	'//i.pinimg.com/736x/ab/cd/ef/abcdef.jpg',
	` ${URL_736}?x=1#y `,
	'https://I.PINIMG.COM/736x/ab/cd/ef/abcdef.jpg',
	`https://bn.opnxng.com/image_proxy.php?url=${URL_736}`,
	`https://bn.opnxng.com/image_proxy.php?url=${encodeURIComponent(URL_736)}`,
	`${ONION}/image_proxy.php?url=${encodeURIComponent(encodeURIComponent(URL_736))}`,
	`https://host.example/sub/image_proxy.php?a=b&url=${encodeURIComponent(URL_736)}&c=d`,
	`/image_proxy.php?url=${URL_736}`,
	'http://proxyrr4qmb46amdiufytunrs6joupqzedxgakcgddmbwbawjk7a.b32.i2p/i.pinimg.com/736x/ab/cd/ef/abcdef.jpg',
	`https://one.example/image_proxy.php?url=${encodeURIComponent(`https://two.example/image_proxy.php?url=${encodeURIComponent(URL_736)}`)}`,
	`${mediaUrl(URL_736)}`
])('recovers %s', (raw) => {
	expect(canonicalImageUrl(raw)).toBe(URL_736);
});

test.each([
	'',
	'not a url',
	'https://evil.example/t/pinimg.com.jpg',
	'https://evil.example/x/i.pinimg.com/736x/a.jpg',
	'https://i.pinimg.com.evil.example/736x/a.jpg',
	'https://evili.pinimg.com/736x/a.jpg',
	'https://i.pinimg.com:8443/736x/a.jpg',
	'https://user:pw@i.pinimg.com/736x/a.jpg',
	'https://i.pinimg.com@evil.example/a.jpg',
	'https://i.pinimg.com/',
	'https://host.example/image_proxy.php?url=https://evil.example/a.jpg',
	'https://host.example/image_proxy.php',
	'javascript:alert(1)//i.pinimg.com/a.jpg',
	'data:image/png;base64,AAAA',
	'file:///i.pinimg.com/a.jpg',
	'https%3A%2F%2'
])('refuses %s', (raw) => {
	expect(canonicalImageUrl(raw)).toBeNull();
});

test('values of another type are refused', () => {
	for (const raw of [null, undefined, 3, {}]) expect(canonicalImageUrl(raw as never)).toBeNull();
});

test('mediaUrl accepts canonical pinimg addresses only', () => {
	expect(mediaUrl(URL_736)).toBe('/_pf/i.pinimg.com/736x/ab/cd/ef/abcdef.jpg');
	expect(mediaUrl('http://i.pinimg.com/a.jpg')).toBe('');
	expect(mediaUrl('https://evil.example/a.jpg')).toBe('');
	expect(mediaUrl('')).toBe('');
});
