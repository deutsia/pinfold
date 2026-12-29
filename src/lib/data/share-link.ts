// A collection shared as a link. It is kept encrypted on Pinfold's own server, and the key is only in the link.
export const SHARE_HOST = 'https://pinfold.deutsia.com';
/** What the server takes. */
export const MAX_PACKED = 4 << 20;

const base64url = (bytes: Uint8Array) => {
	let text = '';
	for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
	return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromBase64url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const sha256 = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

export const shareLink = (key: string) => `${SHARE_HOST}/#${key}`;
/** The server learns this name, and cannot get from it to the key. */
export const shareAddress = async (key: string) => `${SHARE_HOST}/s/${base64url((await sha256(`name:${key}`)).subarray(0, 16)).slice(0, 22)}`;
const cipher = async (key: string) => crypto.subtle.importKey('raw', await sha256(`key:${key}`), 'AES-GCM', false, ['encrypt', 'decrypt']);

// Chats and people leave out the start. Without it, the name must not be the end of another site's address.
const LINK = /(?:(?:https?:\/\/(?:www\.)?|(?<![\w./@=&?%#-])(?:www\.)?)pinfold\.deutsia\.com\/?#|pinfold:\/\/c\/)([A-Za-z0-9_-]{22})(?![A-Za-z0-9_-])/i;
/** Finds the key in a text with such a link. */
export const shareKeyIn = (text: string): string | null => LINK.exec(text)?.[1] ?? null;
/** Also when the link is damaged. Such a text may hold a key, so it must never be sent anywhere as words. */
export const mentionsShare = (text: string): boolean => /pinfold\.deutsia\.com|pinfold:\/\/c\//i.test(text);

async function through(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream, max: number): Promise<Uint8Array<ArrayBuffer>> {
	const writer = stream.writable.getWriter();
	// A failure comes out at the reading end as well.
	writer.write(bytes).then(() => writer.close()).catch(() => {});
	const reader = stream.readable.getReader();
	const parts: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.length;
		if (size > max) {
			await reader.cancel();
			throw new RangeError('too large');
		}
		parts.push(value);
	}
	const all = new Uint8Array(size);
	let at = 0;
	for (const part of parts) {
		all.set(part, at);
		at += part.length;
	}
	return all;
}

/** The key comes from the content, so that sharing the same collection again gives the same link. */
export async function pack(text: string): Promise<{ key: string; body: string }> {
	const key = base64url((await sha256(`content:${text}`)).subarray(0, 16));
	const small = await through(new TextEncoder().encode(text), new CompressionStream('gzip'), Infinity);
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const locked = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cipher(key), small));
	const all = new Uint8Array(iv.length + locked.length);
	all.set(iv);
	all.set(locked, iv.length);
	return { key, body: base64url(all) };
}

/** Throws when it was changed or cut off, or grows beyond `max`. */
export async function unpack(key: string, body: string, max: number): Promise<string> {
	const all = fromBase64url(body.trim());
	const small = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12) }, await cipher(key), all.subarray(12)));
	return new TextDecoder().decode(await through(small, new DecompressionStream('gzip'), max));
}
