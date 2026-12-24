/** For a sticky bar: it moves out of the way while the page is scrolled down, and is there again after a short way up. */
export function comesBack(node: HTMLElement): () => void {
	const UP = 24;
	/** The furthest point since the last turn. */
	let turn = scrollY;
	const onscroll = () => {
		const y = scrollY;
		if (y <= node.offsetHeight || node.contains(document.activeElement)) {
			node.removeAttribute('data-away');
			turn = y;
		} else if (y > turn) {
			// Downwards each step counts, upwards only a real move does.
			if (y - turn > 2) node.setAttribute('data-away', '');
			turn = y;
		} else if (turn - y > UP) {
			node.removeAttribute('data-away');
			turn = y;
		}
	};
	addEventListener('scroll', onscroll, { passive: true });
	return () => removeEventListener('scroll', onscroll);
}
