import type { CutShort, DevicePlugin, Incoming, PhoneLanguage } from '../device.ts';
import { nativeError, pause, type FakeControl } from './control.ts';
import { storeControl, fakeStore } from './store.ts';

const LANGUAGES = ['en-XA', 'ar-XB', ...Object.keys(import.meta.glob('../../../languages/*.json')).map((f) => f.replace(/^.*\/|\.json$/g, ''))];

function createFakeDevice() {
	const listeners = new Set<(i: Incoming) => void>();
	const waiting: Incoming[] = [];
	const cutShortListeners = new Set<(c: CutShort) => void>();
	const languageListeners = new Set<(l: PhoneLanguage) => void>();
	// Android picks the one the app has. Here the test languages count as well.
	const phone = (tag: string): PhoneLanguage => ({ language: LANGUAGES.find((l) => l === tag) ?? LANGUAGES.find((l) => l === tag.split('-')[0]) ?? 'en', locales: [tag] });
	let spoken = phone(globalThis.navigator?.language ?? 'en');

	const control: FakeControl['device'] & { reset(): void } = {
		slowMs: 0,
		failWith: null,
		importText: null,
		exportSaved: true,
		noVideoFile: false,
		sdk: 36,
		calls: [],
		emitIncoming(i) {
			if (listeners.size === 0) waiting.push(i);
			else for (const cb of listeners) cb(i);
		},
		emitCutShort(c) {
			for (const cb of cutShortListeners) cb(c);
		},
		setLanguage(tag) {
			spoken = phone(tag);
			for (const cb of languageListeners) cb(spoken);
		},
		reset() {
			control.slowMs = 0;
			control.failWith = control.importText = null;
			control.exportSaved = true;
			control.noVideoFile = false;
			control.sdk = 36;
			control.calls.length = waiting.length = 0;
		}
	};

	function called(method: string, args: unknown = null) {
		control.calls.push({ method, args });
		if (control.failWith) throw nativeError(control.failWith);
	}

	const written = new Map<string, string>();
	let files = 0;
	let unread = '';
	/** With the text itself, for the tests. */
	function whole({ name, mime, file }: { name: string; mime: string; file: string }) {
		const text = written.get(file);
		if (!text) throw nativeError('BAD_CONTENT');
		written.delete(file);
		return { name, mime, text };
	}

	const plugin: DevicePlugin = {
		async saveMedia(o) {
			if (control.slowMs > 0) await pause(control.slowMs);
			called('saveMedia', o);
			if (o.urls.length === 0) throw nativeError('NOT_ALLOWED');
			if (o.type === 'video' && control.noVideoFile) throw nativeError('BAD_CONTENT');
			const video = o.type === 'video';
			return {
				name: video ? 'video-20261223-141502.mp4' : 'picture-20261223-141502.jpg',
				bytes: 120_000,
				usedIndex: 0,
				folder: video ? 'Movies/Pinfold' : 'Pictures/Pinfold',
				uri: `content://media/external_primary/${video ? 'video' : 'images'}/media/${control.calls.length}`
			};
		},
		openMedia: async (o) => called('openMedia', o),
		copyText: async (o) => called('copyText', o),
		async copyImage(o) {
			if (control.slowMs > 0) await pause(control.slowMs);
			called('copyImage', o);
		},
		shareText: async (o) => called('shareText', o),
		async shareImage(o) {
			if (control.slowMs > 0) await pause(control.slowMs);
			called('shareImage', o);
		},
		async addPart({ file = String(++files), text }) {
			written.set(file, (written.get(file) ?? '') + text);
			return { file };
		},
		shareFile: async (o) => called('shareFile', whole(o)),
		async exportFile(o) {
			called('exportFile', whole(o));
			return { saved: control.exportSaved };
		},
		async importFile(o) {
			called('importFile', o);
			if (control.importText !== null && control.importText.length > o.maxBytes) throw nativeError('TOO_LARGE');
			unread = control.importText ?? '';
			return { file: control.importText === null ? null : 'picked' };
		},
		async readPart() {
			const text = unread.slice(0, 1_000_000);
			unread = unread.slice(text.length);
			return { text };
		},
		async openExternal(o) {
			called('openExternal', o);
			if (!/^https?:\/\//i.test(o.url)) throw nativeError('NOT_ALLOWED');
			return { opened: true };
		},
		openLinkSettings: async () => called('openLinkSettings'),
		setGround: async (o) => called('setGround', o),
		async setWindowPrivacy(o) {
			called('setWindowPrivacy', o);
			return { hideNeedsScreenshotBlock: false };
		},
		async setAppLock(o) {
			called('setAppLock', o);
			return { enabled: o.enabled };
		},
		async info() {
			called('info');
			return { version: '0.0.0-fake', sdk: control.sdk, webView: '0', fontScale: 1 };
		},
		language: async () => spoken,
		async eraseAll() {
			called('eraseAll');
			await fakeStore.clear({ ns: Object.keys(storeControl.dump()) as Parameters<typeof fakeStore.clear>[0]['ns'] });
		},
		async addListener(event: 'incoming' | 'cutShort' | 'language', cb: ((i: Incoming) => void) | ((c: CutShort) => void) | ((l: PhoneLanguage) => void)) {
			if (event === 'language') {
				const heard = cb as (l: PhoneLanguage) => void;
				languageListeners.add(heard);
				return { remove: async () => void languageListeners.delete(heard) };
			}
			if (event === 'cutShort') {
				const told = cb as (c: CutShort) => void;
				cutShortListeners.add(told);
				return { remove: async () => void cutShortListeners.delete(told) };
			}
			const got = cb as (i: Incoming) => void;
			listeners.add(got);
			for (const i of waiting.splice(0)) got(i);
			return {
				async remove() {
					listeners.delete(got);
				}
			};
		}
	};
	return { plugin, control };
}

const device = /* @__PURE__ */ createFakeDevice();
export const fakeDevice = /* @__PURE__ */ (() => device.plugin)();
export const deviceControl = /* @__PURE__ */ (() => device.control)();
