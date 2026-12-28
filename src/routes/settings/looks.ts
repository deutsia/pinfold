// The choices for how the app looks, for Settings and for what a backup would change.
import type { Settings } from '$lib/data/model.ts';
import { plain, t } from '$lib/i18n/index.svelte.ts';

export const themes = () =>
	[
		{ value: 'system', label: t('settings.themeSystem') },
		{ value: 'light', label: t('settings.themeLight') },
		{ value: 'dark', label: t('settings.themeDark') },
		{ value: 'black', label: t('settings.themeBlack') }
	] as const;
export const sizes = () =>
	[
		{ value: 'small', label: t('settings.sizeSmall') },
		{ value: 'normal', label: t('settings.sizeNormal') },
		{ value: 'large', label: t('settings.sizeLarge') }
	] as const;

const switched = (on: boolean) => t(on ? 'settings.on' : 'settings.off');
/** The settings a backup would change, each with the name and the value it has in Settings. */
export function differing(now: Settings, other: Partial<Settings>): string[] {
	const named: { [K in keyof Settings]?: (value: Settings[K]) => [name: string, value: string] } = {
		theme: (v) => [t('settings.theme'), themes().find((o) => o.value === v)!.label],
		accent: (v) => [t('settings.color'), t(`color.${v}`)],
		tileSize: (v) => [t('settings.size'), sizes().find((o) => o.value === v)!.label],
		reduceMotion: (v) => [t('settings.lessMotion'), switched(v)],
		lessData: (v) => [t('settings.lessData'), switched(v)],
		loopShort: (v) => [t('settings.repeat'), switched(v)],
		hideAi: (v) => [t('settings.showAi'), switched(!v)],
		hideShopping: (v) => [t('settings.showProducts'), switched(!v)]
	};
	const said = <K extends keyof Settings>(key: K): string[] => {
		const value = other[key];
		if (value === undefined || value === now[key]) return [];
		const [name, words] = named[key]?.(value as Settings[K]) ?? [];
		// Plain, or the browser finds no direction in it and writes the value before the name in Arabic.
		return name && words ? [plain(t('import.setting', { name, value: words }))] : [];
	};
	return (Object.keys(named) as (keyof Settings)[]).flatMap(said);
}
