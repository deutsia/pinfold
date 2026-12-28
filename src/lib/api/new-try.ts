/** Without a connection a new try fails at once. It has to be seen all the same. */
export const TRY_MS = 600;

/** After a failure (`again`) the next one waits until the screen has shown that something was tried. A success never waits. */
export async function newTry<T>(again: boolean, work: Promise<T>): Promise<T> {
	const start = performance.now();
	try {
		return await work;
	} catch (e) {
		const left = start + TRY_MS - performance.now();
		if (again && left > 0) await new Promise((done) => setTimeout(done, left));
		throw e;
	}
}
