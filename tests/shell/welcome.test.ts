import { expect, test } from 'vitest';
import { TOPICS } from '../../src/lib/data/topics.ts';
import { ART } from '../../src/routes/welcome/art.ts';

test('every topic has its own drawing, and no drawing is left over', () => {
	expect(Object.keys(ART).sort()).toEqual(TOPICS.map((t) => t.name).sort());
});
