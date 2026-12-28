import { describe, expect, test } from 'vitest';
import { hasBar, placeOf, Trail } from '../../src/lib/app/trail.svelte.ts';

/** The parts of a browser that matter here: one row of slots, cut off by each push. */
function browser(start = '/') {
	let n = 0;
	let slots = [{ key: 'k0', url: start }];
	let at = 0;
	const trail = new Trail(start, 'k0');
	return {
		trail,
		push(url: string) {
			slots = [...slots.slice(0, at + 1), { key: `k${++n}`, url }];
			at++;
			trail.pushed(url, slots[at].key);
		},
		replace(url: string) {
			slots[at] = { ...slots[at], url };
			trail.replaced(url, slots[at].key);
		},
		go(to: number) {
			at = to;
			trail.returned(slots[at].url, slots[at].key);
		}
	};
}
const shown = (t: Trail) => `${t.active} ${t.depth} ${t.current.url}`;

describe('where an address belongs', () => {
	test.each([
		['/', 'home'], ['/pin/1', 'home'], ['/settings', 'home'], ['/welcome', 'home'],
		['/search', 'search'], ['/search/results?q=a', 'search'],
		['/library', 'library'], ['/library/recent', 'library'], ['/import?code=a', 'library']
	])('%s: %s', (url, place) => expect(placeOf(url)).toBe(place));

	test('the bar is on first screens, in the library, on results, boards, profiles and pictures', () => {
		const paths = ['/', '/search', '/search/results', '/library', '/board/a/b', '/person/a', '/pin/1', '/settings', '/library/x', '/welcome', '/import'];
		expect(paths.filter(hasBar)).toEqual(['/', '/search', '/search/results', '/library', '/board/a/b', '/person/a', '/pin/1', '/library/x']);
	});
});

test('Back goes down the stack, then to Home as it was left, then out', () => {
	const { trail, push } = browser();
	expect(trail.canGoBack).toBe(false);
	push('/pin/1');
	push('/search');
	push('/search/results?q=a');
	expect(shown(trail)).toBe('search 2 /search/results?q=a');
	expect(trail.before?.screen.url).toBe('/search');
	push('/search');
	expect(shown(trail)).toBe('search 1 /search');
	expect(trail.before).toMatchObject({ place: 'home', depth: 2, screen: { url: '/pin/1' } });
});

test('a planned screen keeps its id, state and position; the slot it takes over is lost to the old one', () => {
	const { trail, push, replace } = browser();
	push('/pin/1');
	const pin = trail.current.id;
	trail.keep(420, { overlay: 1 });
	push('/library');
	push('/library/a');
	const collection = trail.current;
	trail.plan(trail.last('home'));
	replace('/pin/1');
	expect(trail.current).toMatchObject({ id: pin, scroll: 420, state: { overlay: 1 }, slot: collection.slot });
	expect(trail.last('library').screen).toMatchObject({ id: collection.id, slot: null });
});

test('a plan is for one arrival at its own address only', () => {
	const { trail, push } = browser();
	push('/library');
	trail.plan(trail.last('home'));
	push('/library/a');
	expect(shown(trail)).toBe('library 2 /library/a');
	push('/');
	expect(shown(trail)).toBe('home 1 /');
});

test('going to a slot finds the place it belongs to', () => {
	const b = browser();
	b.push('/pin/1');
	b.push('/library');
	b.go(1);
	expect(shown(b.trail)).toBe('home 2 /pin/1');
	b.go(2);
	expect(shown(b.trail)).toBe('library 1 /library');
	b.go(0);
	expect(shown(b.trail)).toBe('home 1 /');
	expect(b.trail.canGoBack).toBe(false);
	// Forward again to something that was dropped from the stack.
	b.go(1);
	expect(shown(b.trail)).toBe('home 2 /pin/1');
});

test('the first screen of a place stays the same one', () => {
	const { trail, push } = browser('/library');
	const { id } = trail.current;
	push('/library/a');
	push('/pin/1');
	push('/library');
	expect(trail.current.id).toBe(id);
	expect(trail.depth).toBe(1);
});

test('replacing changes the address, not the screen, and can lead to another place', () => {
	const { trail, push, replace } = browser();
	push('/search/results?q=a');
	const { id } = trail.current;
	replace('/search/results?q=b');
	expect(trail.current).toMatchObject({ id, url: '/search/results?q=b' });
	replace('/library');
	expect(shown(trail)).toBe('library 1 /library');
	expect(trail.last('home').depth).toBe(1);
});

test('a start deep in the app has the first screen of its place behind it', () => {
	expect(new Trail('/library/a', 'k').before).toMatchObject({ place: 'library', screen: { url: '/library', slot: null } });
	expect(new Trail('/pin/1', 'k').before).toMatchObject({ place: 'home', screen: { url: '/' } });
	expect(new Trail('/welcome', 'k').canGoBack).toBe(false);
});

test('after the first run nothing is behind Home', () => {
	const { trail, push, replace } = browser('/welcome');
	push('/welcome?step=topics');
	expect(trail.before?.screen.url).toBe('/welcome');
	replace('/');
	expect(trail.canGoBack).toBe(false);
});

test('a tap on the active place goes to the list, then to the first screen, and Back takes the last tap back', () => {
	const { trail, push, replace } = browser();
	push('/search');
	push('/search/results?q=a');
	push('/pin/1');
	push('/pin/2');
	trail.keep(300, {});
	const deep = trail.current.id;
	const step = trail.list;
	expect(step.screen.url).toBe('/search/results?q=a');
	trail.leave(trail.above(step));
	trail.plan(step);
	replace('/search/results?q=a');
	expect(shown(trail)).toBe('search 2 /search/results?q=a');
	expect(trail.list.screen.url).toBe('/search');

	const back = trail.before!;
	expect(back).toMatchObject({ place: 'search', depth: 4, screen: { url: '/pin/2', scroll: 300 } });
	trail.plan(back);
	replace('/pin/2');
	expect(trail.current.id).toBe(deep);
	expect(shown(trail)).toBe('search 4 /pin/2');
	expect(trail.before?.screen.url).toBe('/pin/1');
});

test('after going on from there Back no longer returns to what the tap left', () => {
	const { trail, push, replace } = browser();
	push('/pin/1');
	const step = trail.list;
	trail.leave(trail.above(step));
	trail.plan(step);
	replace('/');
	expect(trail.canGoBack).toBe(true);
	push('/pin/2');
	expect(trail.before?.screen.url).toBe('/');
});
