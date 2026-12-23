/** Arrow keys inside a role="radiogroup": they move and choose, as with real radio buttons. A group may hold another one. */
export function radioKeys(e: KeyboardEvent & { currentTarget: HTMLElement }): void {
	const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
	const group = e.currentTarget;
	const own = (el: Element) => el.closest('[role="radiogroup"]') === group;
	if (!step || !(e.target instanceof HTMLElement) || !e.target.matches('[role="radio"]') || !own(e.target)) return;
	e.preventDefault();
	const all = [...group.querySelectorAll<HTMLElement>('[role="radio"]')].filter(own);
	const next = all[(all.indexOf(e.target) + step + all.length) % all.length];
	next.focus();
	next.click();
}
