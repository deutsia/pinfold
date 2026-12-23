import { Haptics, ImpactStyle } from '@capacitor/haptics';

export function haptic(kind: 'light' | 'medium' = 'light'): void {
	Haptics.impact({ style: kind === 'light' ? ImpactStyle.Light : ImpactStyle.Medium }).catch(() => {});
}
