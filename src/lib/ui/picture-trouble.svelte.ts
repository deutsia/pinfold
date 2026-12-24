// Pictures fail one by one and without a reason. When several in a row do, something larger is wrong.
const MANY = 3;
let row = $state(0);
let some = $state(false);

export const pictureTrouble = {
	/** One after another did not load, and none did in between. */
	get many() {
		return row >= MANY;
	},
	/** Nothing to look at: not one has loaded since the app was started. */
	get none() {
		return !some;
	},
	/** The first try of a picture. */
	report(loaded: boolean) {
		row = loaded ? 0 : row + 1;
		if (loaded) some = true;
	}
};
