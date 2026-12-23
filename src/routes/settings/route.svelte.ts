import { Router, type RouteState } from '$lib/native/index.ts';

/** Whether an instance is on, as the router reports it, kept up to date while a screen shows it. Call it while a component is being set up. */
export function watchRoute(): { readonly state: RouteState | null; readonly failed: boolean; put(s: RouteState): void } {
	let state = $state.raw<RouteState | null>(null);
	let failed = $state(false);
	const put = (s: RouteState) => {
		if (!state || s.epoch >= state.epoch) state = s;
	};
	$effect(() => {
		let gone = false;
		const listening = Router.addListener('route', put);
		Router.getRoute().then(
			(s) => !gone && put(s),
			() => (failed = true)
		);
		return () => {
			gone = true;
			listening.then((l) => l.remove()).catch(() => {});
		};
	});
	return {
		get state() {
			return state;
		},
		get failed() {
			return failed;
		},
		put
	};
}
