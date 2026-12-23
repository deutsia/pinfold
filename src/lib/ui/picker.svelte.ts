import { mount, unmount } from 'svelte';
import type { Pin } from '../api/types.ts';
import CollectionPicker from './CollectionPicker.svelte';

/** Opens the collection sheet from anywhere, also from a message after the screen has changed. */
export function chooseCollection(pin: Pin): void {
	let current = $state.raw<Pin | null>(pin);
	const target = document.createElement('div');
	document.body.append(target);
	const view = mount(CollectionPicker, {
		target,
		props: {
			get pin() {
				return current;
			},
			onclose() {
				current = null;
				setTimeout(() => {
					void unmount(view);
					target.remove();
				}, 400);
			}
		}
	});
}
