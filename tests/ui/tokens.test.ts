import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { ACCENTS } from '../../src/lib/ui/theme.ts';

const root = join(import.meta.dirname, '../..');
const css = readFileSync(join(root, 'src/app.css'), 'utf8');

function block(selector: string): Record<string, string> {
	const at = css.indexOf(selector);
	expect(at, selector).toBeGreaterThanOrEqual(0);
	const body = css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
	return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
}
const light = block(':root {');
const dark = block(":root[data-theme='dark'],");
const black = { ...dark, ...block(":root[data-theme='black'] {") };

function luminance(hex: string) {
	const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string) {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}

test.each([['light', light], ['dark', dark], ['black', black]] as const)('%s: text 4.5, controls 3, for every accent', (name, t) => {
	for (const surface of [t.ground, t.raised, t.sunk]) {
		for (const text of [t.ink, t['ink-2'], t.danger]) expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5);
		expect(contrast(t.edge, surface)).toBeGreaterThanOrEqual(3);
		for (const a of ACCENTS) expect(contrast(name === 'light' ? a.light : a.dark, surface)).toBeGreaterThanOrEqual(4.5);
	}
	for (const a of ACCENTS) expect(contrast(t['on-accent'], name === 'light' ? a.light : a.dark)).toBeGreaterThanOrEqual(4.5);
});

test('the system theme uses the same dark colours', () => {
	expect(block(":root[data-theme='system']")).toEqual(dark);
});

test('the accents for the settings are the ones in the stylesheet', () => {
	for (const a of ACCENTS) {
		const b = a.key === 'rose' ? light : block(`:root[data-accent='${a.key}']`);
		expect([b['accent-light'], b['accent-dark']]).toEqual([a.light, a.dark]);
	}
});

test('the fonts are the pinned package files, with the licence', () => {
	const from = join(root, 'node_modules/@fontsource-variable/bricolage-grotesque');
	let bytes = 0;
	for (const s of ['latin', 'latin-ext', 'vietnamese']) {
		const name = `bricolage-grotesque-${s}-opsz-normal.woff2`;
		const ours = readFileSync(join(root, 'static/fonts', name));
		expect(ours.equals(readFileSync(join(from, 'files', name)))).toBe(true);
		expect(css).toContain(`/fonts/${name}`);
		bytes += ours.length;
	}
	expect(bytes).toBeLessThan(125_000);
	expect(readFileSync(join(root, 'static/fonts/LICENSE.txt'), 'utf8')).toContain('SIL OPEN FONT LICENSE');
});
