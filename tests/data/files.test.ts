import { expect, test, vi } from 'vitest';
import { fakes } from '../../src/lib/native/fake/index.ts';
import { exportFile, importFile, PART, shareFile } from '../../src/lib/native/files.ts';
import { Device } from '../../src/lib/native/index.ts';

const sent = () => fakes.device.calls.map((c) => c.args as { name: string; text: string });

test('a large text goes to its file in parts, and no character is cut in two', async () => {
	fakes.reset();
	const added = vi.spyOn(Device, 'addPart');
	const long = `${'a'.repeat(PART - 1)}\u{1F337}${'b'.repeat(PART)}`;
	expect(await exportFile('a.json', 'text/plain', ['[', long, ']'])).toBe(true);
	expect(sent()[0]).toEqual({ name: 'a.json', mime: 'text/plain', text: `[${long}]` });
	const parts = added.mock.calls.map(([o]) => o.text);
	expect(parts.every((p) => p.length <= PART + 1 && p.isWellFormed())).toBe(true);
	await shareFile('b.json', 'text/plain', ['x']);
	expect(sent()[1].text).toBe('x');
	fakes.device.importText = long;
	expect(await importFile(1e9)).toBe(long);
	fakes.device.importText = null;
	expect(await importFile(1e9)).toBeNull();
});
