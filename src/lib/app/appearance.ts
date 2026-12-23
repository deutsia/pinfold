import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import type { Settings } from '../data/model.ts';
import { Device } from '../native/index.ts';
import { applyAppearance } from '../ui/index.ts';

const BARS: Record<Settings['theme'], SystemBarsStyle> = {
	// Follows the phone by itself, also when that changes later.
	system: SystemBarsStyle.Default,
	light: SystemBarsStyle.Light,
	// Light signs on dark ground.
	dark: SystemBarsStyle.Dark,
	black: SystemBarsStyle.Dark
};

let last = '';

/** Colours of the page, of the window behind it, and of the signs in the status and navigation bar. */
export function showAppearance({ theme, accent, reduceMotion }: Pick<Settings, 'theme' | 'accent' | 'reduceMotion'>): void {
	const now = [theme, accent, reduceMotion].join();
	if (now === last) return;
	last = now;
	applyAppearance({ theme, accent, reduceMotion });
	const ground = getComputedStyle(document.documentElement).getPropertyValue('--ground').trim();
	// The build shortens #000000 to #000.
	const color = theme === 'system' ? null : ground.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3');
	// In this order: Capacitor also paints the window, always in the colour of the phone's own theme.
	void SystemBars.setStyle({ style: BARS[theme] })
		.catch(() => {})
		.then(() => Device.setGround({ color }))
		.catch(() => {});
}
