// Texts to and from files. They cross the bridge in parts, because a large backup in one piece needs more memory than
// Android gives the app.
import { Device } from './index.ts';

export const PART = 1_000_000;

async function hand(texts: string[]): Promise<string> {
	let file: string | undefined;
	for (const text of texts) {
		for (let from = 0; from < text.length; ) {
			// Not between the two halves of a character.
			const to = from + PART + (/[\uD800-\uDBFF]/.test(text.charAt(from + PART - 1)) ? 1 : 0);
			({ file } = await Device.addPart({ file, text: text.slice(from, to) }));
			from = to;
		}
	}
	return file ?? '';
}

/** `texts` are written one after another. */
export async function shareFile(name: string, mime: string, texts: string[]): Promise<void> {
	await Device.shareFile({ name, mime, file: await hand(texts) });
}

/** False when the user chose no place for it. */
export async function exportFile(name: string, mime: string, texts: string[]): Promise<boolean> {
	return (await Device.exportFile({ name, mime, file: await hand(texts) })).saved;
}

/** Null when the user chose nothing. */
export async function importFile(maxBytes: number): Promise<string | null> {
	const { file } = await Device.importFile({ maxBytes });
	if (file === null) return null;
	const parts: string[] = [];
	for (;;) {
		const { text } = await Device.readPart({ file });
		if (text === '') return parts.join('');
		parts.push(text);
	}
}
