import { language } from '$lib/i18n/index.svelte.ts';

/** Arrow keys inside a role="radiogroup": they move and choose, as with real radio buttons. */
export function radioKeys(e: KeyboardEvent & { currentTarget: HTMLElement }): void {
	const right = language.rtl ? -1 : 1;
	const step = { ArrowRight: right, ArrowDown: 1, ArrowLeft: -right, ArrowUp: -1 }[e.key];
	const group = e.currentTarget;
	if (!step || !(e.target instanceof HTMLElement) || !e.target.matches('[role="radio"]')) return;
	e.preventDefault();
	const all = [...group.querySelectorAll<HTMLElement>('[role="radio"]')];
	const next = all[(all.indexOf(e.target) + step + all.length) % all.length];
	next.focus();
	next.click();
}
