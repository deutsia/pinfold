import type { Settings } from '../data/model.ts';

export const ACCENTS: readonly { key: Settings['accent']; light: string; dark: string }[] = [
	{ key: 'rose', light: '#b5322a', dark: '#f2705f' },
	{ key: 'leaf', light: '#33692f', dark: '#93bf7d' },
	{ key: 'ochre', light: '#7e5200', dark: '#dda83f' },
	{ key: 'sea', light: '#14657a', dark: '#62b9ce' },
	{ key: 'iris', light: '#5b47a8', dark: '#ae9ef0' },
	{ key: 'ink', light: '#261c1b', dark: '#f3edea' }
];

/** Puts the appearance settings on <html>. Call it before the first paint and after each change. */
export function applyAppearance({ theme, accent, reduceMotion }: Pick<Settings, 'theme' | 'accent' | 'reduceMotion'>) {
	const { dataset } = document.documentElement;
	dataset.theme = theme;
	dataset.accent = accent;
	if (reduceMotion) dataset.motion = 'reduced';
	else delete dataset.motion;
}

export function reducedMotion(): boolean {
	return (
		document.documentElement.dataset.motion === 'reduced' ||
		(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
	);
}

/** 1 = normal text, 2 = 200%. */
export function fontScale(): number {
	return parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1;
}
