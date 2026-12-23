import type { PlayerPlugin } from '../player.ts';
import { nativeError, type FakeControl } from './control.ts';
import { fakeRouter } from './router.ts';

function createFakePlayer() {
	const control: FakeControl['player'] & { reset(): void } = {
		failWith: null,
		played: [],
		reset() {
			control.failWith = null;
			control.played.length = 0;
		}
	};
	const plugin: PlayerPlugin = {
		async play({ url }) {
			if (control.failWith) throw nativeError(control.failWith);
			if (!(await fakeRouter.getRoute()).caps.video) throw nativeError('NOT_ON_ROUTE');
			control.played.push(url);
			return { positionMs: 0 };
		}
	};
	return { plugin, control };
}

const player = /* @__PURE__ */ createFakePlayer();
export const fakePlayer = /* @__PURE__ */ (() => player.plugin)();
export const playerControl = /* @__PURE__ */ (() => player.control)();
