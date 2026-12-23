// Draws the screens into PINFOLD_SHOTS for looking at them. Skipped without it.
import { mkdirSync } from 'node:fs';
import { afterAll, beforeAll, test } from 'vitest';
import { startHarness, type Harness } from '../harness/browser.ts';
import { SCREENS } from './screens.ts';

const OUT = process.env.PINFOLD_SHOTS;
const only = process.env.PINFOLD_ONLY?.split(',');

let app: Harness;
beforeAll(async () => {
	if (!OUT) return;
	mkdirSync(OUT, { recursive: true });
	app = await startHarness();
});
afterAll(() => app?.close());

test.runIf(OUT).each([['light', 1], ['dark', 1], ['black', 1], ['light', 2], ['black', 2], ['dark', 2]] as const)('%s at %s x', async (theme, textScale) => {
	for (const s of SCREENS) {
		if (only && !only.includes(s.name)) continue;
		const { page, close } = await s.open(app, theme, textScale);
		await page.screenshot({ path: `${OUT}/${s.name}-${theme}-${textScale}.png` });
		await close();
	}
}, 120_000);

