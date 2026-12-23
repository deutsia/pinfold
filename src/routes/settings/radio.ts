/** Arrow keys inside a role="radiogroup": they move and choose, as with real radio buttons. */
export function radioKeys(e: KeyboardEvent & { currentTarget: HTMLElement }): void {
	const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
	const group = e.currentTarget;
	if (!step || !(e.target instanceof HTMLElement) || !e.target.matches('[role="radio"]')) return;
	e.preventDefault();
	const all = [...group.querySelectorAll<HTMLElement>('[role="radio"]')];
	const next = all[(all.indexOf(e.target) + step + all.length) % all.length];
	next.focus();
	next.click();
}
