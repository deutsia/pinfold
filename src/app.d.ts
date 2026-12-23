import type { Pin } from '$lib/api/types.ts';

declare global {
	/** True in tests, `vite dev` and `npm run build:fakes`. False in every build that ships. */
	const __PINFOLD_FAKES__: boolean;

	namespace App {
		interface PageState {
			/** The pin a tile was opened from, so detail needs no request. */
			pin?: Pin;
			/** Number of open layers (sheet, viewer) this history entry stands for. */
			overlay?: number;
		}
	}
}

export {};
