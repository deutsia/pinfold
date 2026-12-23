// Three settings are carried out by native code, which keeps its own copy for the time before the page runs.
import type { Settings } from '../data/model.ts';
import { settings, settingsTable } from '../data/settings.svelte.ts';
import { codeOf, Device, Router } from '../native/index.ts';
import { toast } from '../ui/index.ts';

export const MB = 1024 * 1024;

/**
 * Loaded pictures show what was looked at, so they go at each start, unless the user turned that off. Someone who keeps
 * the viewing history has that list anyway: then they stay, unless the user asked for this.
 */
export const clearsOnStart = (
	s: Pick<Settings, 'history' | 'clearCacheOnStart'>,
	asked = settingsTable.isChosen('clearCacheOnStart')
) => s.clearCacheOnStart && (s.history !== 'keep' || asked);

const sent: Record<'cache' | 'window' | 'lock', string> = { cache: '', window: '', lock: '' };

/** Runs `send` when the values differ from what native code took last. */
async function pass(what: keyof typeof sent, values: unknown[], send: () => Promise<void>) {
	const now = JSON.stringify(values);
	if (sent[what] === now) return;
	await send();
	sent[what] = now;
}

async function passCache(s: Settings) {
	const clearOnStart = clearsOnStart(s);
	const maxBytes = s.cacheMb * MB;
	await pass('cache', [maxBytes, clearOnStart], () => Router.setCache({ maxBytes, clearOnStart }));
}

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
				codeOf(e) === 'NOT_SUPPORTED' && appLock
					? 'App lock needs a screen lock. Set one in the settings of the phone.'
					: 'App lock could not be changed.'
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
		await passCache(s).catch(() => toast('The setting for stored pictures could not be applied.'));
		await passWindow(s).catch(() => toast('Hiding the app in recent apps could not be applied.'));
		await passLock(s);
	});
	queue = run.catch(() => {});
	return run;
}
