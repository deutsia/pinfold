<script lang="ts">
	import { t } from '$lib/i18n/index.svelte.ts';
	import font from '../../../../../static/fonts/LICENSE.txt?raw';
	import gpl from '../../../../../LICENSE?raw';
	import { Header, Row } from '$lib/ui/index.ts';
	import apache from './apache-2.0.txt?raw';
	import mit from './mit.txt?raw';

	const PARTS: { key: string; name: string; license: string; holders: string[]; text: string }[] = [
		{ key: 'pinfold', name: 'Pinfold', license: 'GNU General Public License, version 3', holders: [], text: gpl },
		{
			key: 'mit',
			name: 'Svelte, Capacitor and Tailwind CSS',
			license: 'MIT License',
			holders: [
				'Svelte: Copyright (c) 2016-2026 Svelte Contributors',
				'SvelteKit: Copyright (c) 2020 SvelteKit Contributors',
				'devalue: Copyright (c) 2018-19 devalue Contributors',
				'esm-env: Copyright 2022 Benjamin McCann',
				'Capacitor: Copyright (c) 2017-present Drifty Co.',
				'Capacitor plugins: Copyright 2020-present Ionic',
				'Tailwind CSS: Copyright (c) Tailwind Labs, Inc.'
			],
			text: mit
		},
		{
			key: 'apache',
			name: 'OkHttp, Okio, Kotlin, AndroidX and Media3',
			license: 'Apache License, version 2.0',
			holders: [
				'OkHttp and Okio: Copyright Square, Inc.',
				'Kotlin: Copyright JetBrains s.r.o. and Kotlin contributors',
				'AndroidX and Media3: Copyright The Android Open Source Project'
			],
			text: apache
		},
		{ key: 'font', name: 'Bricolage Grotesque', license: 'SIL Open Font License, version 1.1', holders: [], text: font }
	];

	let open = $state<string | null>(null);

	/** The files break their lines at 80 letters. On a phone each paragraph flows instead. */
	const paragraphs = (text: string) =>
		text
			.replace(/\r/g, '')
			.split(/\n\s*\n/)
			.map((p) => p.trim().replace(/\s+/g, ' '))
			.filter(Boolean);
</script>

<svelte:head><title>{t('place.licenses')}</title></svelte:head>

<Header title={t('place.licenses')} back sticky />
<main data-screen="settings-licenses" class="set">
	<p class="lead">{t('about.licensesText')}</p>
	{#each PARTS as p (p.key)}
		<Row title={p.name} sub={p.license} checked={open === p.key} onclick={() => (open = open === p.key ? null : p.key)} />
		{#if open === p.key}
			<section aria-label={t('about.fullText', { license: p.license })} lang="en" dir="ltr">
				{#each p.holders as h (h)}<p class="holder">{h}</p>{/each}
				{#each paragraphs(p.text) as text, i (i)}<p>{text}</p>{/each}
			</section>
		{/if}
	{/each}
</main>

<style>
	section {
		padding-block: 12px;
		border-bottom: 1px solid var(--line);
		font-size: 0.875rem;
		line-height: 1.25rem;
		color: var(--ink-2);
	}
	section p {
		padding-block: 5px;
	}
	.holder {
		padding-block: 1px;
		color: var(--ink);
	}
</style>
