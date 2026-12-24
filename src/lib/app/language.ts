import { loadLanguage, useLanguage } from '../i18n/index.svelte.ts';
import { Device, type PhoneLanguage } from '../native/index.ts';

let latest = 0;
let listening = false;

async function show({ language, locales }: PhoneLanguage): Promise<void> {
	const mine = ++latest;
	const next = await loadLanguage(language, locales);
	if (mine === latest) useLanguage(next);
}

/** The page speaks the language Android picked for the app's own texts, and follows when it changes. Never rejects. */
export async function followLanguage(): Promise<void> {
	if (!listening) {
		listening = true;
		void Device.addListener('language', (next) => void show(next).catch(() => {})).catch(() => (listening = false));
	}
	await Device.language().then(show).catch(() => {});
}
