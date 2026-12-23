let field: HTMLInputElement | null = null;

/** The search field of the screen that is showing. */
export function useSearchField(input: HTMLInputElement): () => void {
	field = input;
	return () => {
		if (field === input) field = null;
	};
}

/** For a tap on Search while Search is already open. False when there is no search field on the screen. */
export function focusSearchField(): boolean {
	if (!field?.isConnected) return false;
	window.scrollTo(0, 0);
	field.focus();
	field.select();
	return true;
}
