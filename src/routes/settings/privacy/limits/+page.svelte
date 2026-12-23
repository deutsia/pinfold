<script lang="ts">
	import { clearsOnStart } from '$lib/app/native-settings.ts';
	import { settings } from '$lib/data/settings.svelte.ts';
	import { Header } from '$lib/ui/index.ts';

	const s = $derived(settings.current);
	const kept = $derived(
		[
			'what you save, follow and hide',
			'your settings',
			'what Home showed last',
			s.history === 'keep' && 'your viewing history',
			s.recentSearches && 'your recent searches',
			s.cacheMb > 0 && (clearsOnStart(s) ? 'loaded pictures, until the next start' : 'loaded pictures')
		].filter((x) => typeof x === 'string')
	);

	const parts = $derived([
		{
			title: 'Pinterest can still recognize patterns',
			lines: [
				'Pinfold has no account, sends no cookies and gives no name. But the same follows, or a rare search, can show that it is you again.',
				'Pinfold calls itself a desktop browser. Pinterest can probably tell that it is not one.'
			]
		},
		{
			title: 'What leaves Pinfold is outside its reach',
			lines: [
				'Websites open in your browser. It does not use the route chosen here, not even Tor.',
				'What you share, copy or download can be seen by the apps that get it. Downloads are in the gallery, where other apps can find them.',
				'The keyboard is asked not to learn from what you type. It may do so anyway.'
			]
		},
		{
			title: 'What is on this phone is not encrypted by Pinfold',
			lines: [
				`Right now it keeps ${kept.slice(0, -1).join(', ')} and ${kept.at(-1)}.`,
				'App lock covers the screen. Somebody who can get past the lock of the phone, or take data out of it, can read all of this.',
				'The backup of Android leaves Pinfold out. Save a backup file yourself if you want one.'
			]
		},
		{
			title: 'When a route fails',
			lines: [
				'Pinfold stops and says so. It never changes to another route by itself.',
				'If your Tor or I2P app is not running, another app on this phone could answer in its place. It would see which servers Pinfold asks for, and with an http address also the searches.'
			]
		},
		{
			title: 'Old links',
			lines: [
				'Old share codes are fetched from paste.rs, and short links from pin.it. Both use your route, and both services see the request. With an instance, neither is fetched.'
			]
		}
	]);
</script>

<svelte:head><title>What Pinfold cannot hide</title></svelte:head>

<Header title="What Pinfold cannot hide" back sticky />
<main data-screen="settings-limits" class="set">
	{#each parts as part (part.title)}
		<h2>{part.title}</h2>
		{#each part.lines as line (line)}<p>{line}</p>{/each}
	{/each}
</main>

<style>
	p {
		padding-block: 4px;
		color: var(--ink-2);
	}
</style>
