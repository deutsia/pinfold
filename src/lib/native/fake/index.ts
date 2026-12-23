import type { FakeControl } from './control.ts';
import { deviceControl } from './device.ts';
import { playerControl } from './player.ts';
import { routerControl } from './router.ts';
import { storeControl } from './store.ts';

/** Unit tests import this. In a browser it is `window.__pinfold`, see ../index.ts. */
export const fakes: FakeControl = {
	router: routerControl,
	store: storeControl,
	device: deviceControl,
	player: playerControl,
	reset() {
		routerControl.reset();
		storeControl.reset();
		deviceControl.reset();
		playerControl.reset();
	}
};

export type * from './control.ts';
