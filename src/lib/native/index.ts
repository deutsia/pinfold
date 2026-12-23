import { Capacitor, registerPlugin } from '@capacitor/core';
import type { DevicePlugin } from './device.ts';
import { fakeDevice } from './fake/device.ts';
import { fakes } from './fake/index.ts';
import { fakePlayer } from './fake/player.ts';
import { fakeRouter } from './fake/router.ts';
import { fakeStore } from './fake/store.ts';
import type { PlayerPlugin } from './player.ts';
import type { RouterPlugin } from './router.ts';
import type { StorePlugin } from './store.ts';

// __PINFOLD_FAKES__ is a build constant, so shipped builds drop the fakes and their fixtures.
const fake = __PINFOLD_FAKES__ && !Capacitor.isNativePlatform();

export const Router: RouterPlugin = fake ? fakeRouter : registerPlugin<RouterPlugin>('Router');
export const Store: StorePlugin = fake ? fakeStore : registerPlugin<StorePlugin>('Store');
export const Device: DevicePlugin = fake ? fakeDevice : registerPlugin<DevicePlugin>('Device');
export const Player: PlayerPlugin = fake ? fakePlayer : registerPlugin<PlayerPlugin>('Player');

// Browser tests steer the fakes through window.__pinfold.
if (fake) Object.assign(globalThis, { __pinfold: fakes });

export { codeOf } from './errors.ts';
export type { NativeCode, PlayerCode, StoreCode } from './errors.ts';
export type * from './device.ts';
export type * from './player.ts';
export type * from './router.ts';
export type * from './store.ts';
