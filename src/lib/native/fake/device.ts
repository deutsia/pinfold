import type { DevicePlugin, Incoming } from '../device.ts';
import { nativeError, type FakeControl } from './control.ts';
import { storeControl, fakeStore } from './store.ts';

function createFakeDevice() {
	const listeners = new Set<(i: Incoming) => void>();
	const waiting: Incoming[] = [];

	const control: FakeControl['device'] & { reset(): void } = {
		failWith: null,
		importText: null,
		exportSaved: true,
		noVideoFile: false,
		calls: [],
		emitIncoming(i) {
			if (listeners.size === 0) waiting.push(i);
			else for (const cb of listeners) cb(i);
		},
		reset() {
			control.failWith = control.importText = null;
			control.exportSaved = true;
			control.noVideoFile = false;
			control.calls.length = waiting.length = 0;
		}
	};

	function called(method: string, args: unknown = null) {
		control.calls.push({ method, args });
		if (control.failWith) throw nativeError(control.failWith);
	}

	const plugin: DevicePlugin = {
		async saveMedia(o) {
			called('saveMedia', o);
			if (o.urls.length === 0) throw nativeError('NOT_ALLOWED');
			if (o.type === 'video' && control.noVideoFile) throw nativeError('BAD_CONTENT');
			return { name: o.type === 'video' ? 'video-20261223-141502.mp4' : 'picture-20261223-141502.jpg', bytes: 120_000, usedIndex: 0 };
		},
		copyText: async (o) => called('copyText', o),
		copyImage: async (o) => called('copyImage', o),
		shareText: async (o) => called('shareText', o),
		shareImage: async (o) => called('shareImage', o),
		shareFile: async (o) => called('shareFile', o),
		async exportFile(o) {
			called('exportFile', o);
			return { saved: control.exportSaved };
		},
		async importFile(o) {
			called('importFile', o);
			if (control.importText !== null && control.importText.length > o.maxBytes) throw nativeError('TOO_LARGE');
			return { text: control.importText };
		},
		async openExternal(o) {
			called('openExternal', o);
			if (!/^https?:\/\//i.test(o.url)) throw nativeError('NOT_ALLOWED');
			return { opened: true };
		},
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
			return { version: '0.0.0-fake', sdk: 36, webView: '0', fontScale: 1 };
		},
		async eraseAll() {
			called('eraseAll');
			await fakeStore.clear({ ns: Object.keys(storeControl.dump()) as Parameters<typeof fakeStore.clear>[0]['ns'] });
		},
		async addListener(_event, cb) {
			listeners.add(cb);
			for (const i of waiting.splice(0)) cb(i);
			return {
				async remove() {
					listeners.delete(cb);
				}
			};
		}
	};
	return { plugin, control };
}

const device = /* @__PURE__ */ createFakeDevice();
export const fakeDevice = /* @__PURE__ */ (() => device.plugin)();
export const deviceControl = /* @__PURE__ */ (() => device.control)();
