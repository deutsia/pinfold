import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import type { Settings } from '../data/model.ts';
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

/** Colours of the page and of the signs in the status and navigation bar. */
export function showAppearance({ theme, accent, reduceMotion }: Pick<Settings, 'theme' | 'accent' | 'reduceMotion'>): void {
	const now = [theme, accent, reduceMotion].join();
	if (now === last) return;
	last = now;
	applyAppearance({ theme, accent, reduceMotion });
	void SystemBars.setStyle({ style: BARS[theme] }).catch(() => {});
}
