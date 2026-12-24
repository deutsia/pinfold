// Three settings are carried out by native code, which keeps its own copy for the time before the page runs.
import { t } from '../i18n/index.svelte.ts';
import type { Settings } from '../data/model.ts';
import { settings, settingsTable } from '../data/settings.svelte.ts';
import { codeOf, Device, Router } from '../native/index.ts';
import { toast } from '../ui/index.ts';

/** Room for loaded pictures. The oldest go first. */
const CACHE_BYTES = 250 * 1024 * 1024;

/** Loaded pictures show what was looked at, so they go at each start, unless the user keeps them. */
export const sendCache = (clearOnStart: boolean) => Router.setCache({ maxBytes: CACHE_BYTES, clearOnStart });

const sent: Record<'cache' | 'window' | 'lock', string> = { cache: '', window: '', lock: '' };

/** Runs `send` when the values differ from what native code took last. */
async function pass(what: keyof typeof sent, values: unknown[], send: () => Promise<void>) {
	const now = JSON.stringify(values);
	if (sent[what] === now) return;
	await send();
	sent[what] = now;
}

const passCache = (s: Settings) => pass('cache', [s.clearCacheOnStart], () => sendCache(s.clearCacheOnStart));

async function passWindow(s: Settings) {
	const { hideInRecents, blockScreenshots } = s;
	if (hideInRecents && !settingsTable.isChosen('hideInRecents') && (await Device.info()).sdk < 33) {
		// Below Android 13 hiding also blocks screenshots, so there it is only on when asked for. Stored, so that the
		// settings show what is true. The change comes back here.
		if ((await settings.set({ hideInRecents: false })).ok) return;
	}
	await pass('window', [hideInRecents, blockScreenshots], async () => {
		await Device.setWindowPrivacy({ hideInRecents, blockScreenshots });
	});
}

async function passLock({ appLock }: Settings) {
	// Asks for the screen lock only when it differs from what native code has.
	await pass('lock', [appLock], async () => {
		let is = !appLock;
		try {
			is = (await Device.setAppLock({ enabled: appLock })).enabled;
		} catch (e) {
			toast(
				t(codeOf(e) === 'NOT_SUPPORTED' && appLock ? 'privacy.lockNeedsScreenStart' : 'privacy.lockFailed')
			);
		}
		if (is !== appLock) await settings.set({ appLock: is });
	});
}

let queue: Promise<unknown> = Promise.resolve();

/** Call it after loading and after each change. Unchanged values are not sent again. */
export function passSettings(): Promise<void> {
	const run = queue.then(async () => {
		// The newest ones, which may have changed while waiting.
		const s = settings.current;
		await passCache(s).catch(() => toast(t('privacy.loadedFailed')));
		await passWindow(s).catch(() => toast(t('privacy.recentsFailed')));
		await passLock(s);
	});
	queue = run.catch(() => {});
	return run;
}
