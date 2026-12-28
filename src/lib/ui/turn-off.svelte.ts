import { instanceOf } from '../instance.ts';
import { Router } from '../native/index.ts';

type Then = () => unknown;
let asked = $state.raw<Then | null>(null);

/** The question before the instance is turned off, for a screen that shows something no instance can. The layout draws it. */
export const turnOffQuestion = {
	/** What was asked for, and is shown after a yes. */
	get then() {
		return asked;
	},
	close() {
		asked = null;
	}
};

/** `then` runs only after a yes, or at once when no instance is on any more. */
export async function askTurnOff(then: Then): Promise<void> {
	const state = await Router.getRoute().catch(() => null);
	if (instanceOf(state?.config)) asked = then;
	else void then();
}
