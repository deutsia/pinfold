<script lang="ts">
	import { page } from '$app/state';
	import { ApiError, type FailureKind, type Pin } from '../../../src/lib/api/types.ts';
	import { library } from '../../../src/lib/data/library.svelte.ts';
	import type { Settings } from '../../../src/lib/data/model.ts';
	import { settings } from '../../../src/lib/data/settings.svelte.ts';
	import { allowPin, loadScreen, pagedList } from '../../../src/lib/list/index.ts';
	import {
		BoardTile, BottomBar, Button, CollectionPicker, Confirm, Field, Header, Icon, IconButton, LinkSheet,
		PersonRow, Picture, PinActions, PinGrid, PullRefresh, Row, State, Switch, TabRow, toast, type IconName, type Place
	} from '../../../src/lib/ui/index.ts';
	import { ICONS } from '../../../src/lib/ui/icons.ts';
	import { sampleLoader, samplePin } from './data.ts';

	const q = page.url.searchParams;
	const num = (key: string, or: number) => Number(q.get(key) ?? or);
	const theme = (q.get('theme') ?? 'light') as Settings['theme'];
	const accent = (q.get('accent') ?? 'rose') as Settings['accent'];
	void settings.set({ theme, accent, reduceMotion: q.has('still'), tileSize: (q.get('size') ?? 'normal') as Settings['tileSize'] });

	let view = $state(q.get('view') ?? 'home');
	let place = $state<Place>('home');
	let tab = $state('all');
	let text = $state(q.get('text') ?? 'ceramic');
	let open = $state(true);
	let on = $state([false, true, false, true]);
	let picked = $state.raw<ReadonlySet<string>>(new Set());

	const kinds: FailureKind[] = [
		'offline', 'route-down', 'route-blocked', 'not-on-route', 'refused', 'not-found', 'unreadable', 'timeout', 'cancelled'
	];
	const { load, calls } = sampleLoader({
		total: num('total', 60),
		page: num('page', 25),
		failAt: num('failAt', 0),
		kind: (q.get('kind') ?? 'timeout') as FailureKind,
		overlap: num('overlap', 0),
		delay: num('delay', 0)
	});
	let key = $state('kit-1');
	const make = () => pagedList<Pin>({ load, allow: allowPin, initial: loadScreen<Pin>(key) });
	let list = $state.raw(make());
	const pin = samplePin(1);
	const words = ['ceramic vases', 'ceramic glaze ideas', 'ceramic mugs handmade'];
	const covers = (n: number) => [0, 1, 2].map((i) => ({ image: samplePin(n + i).image, color: samplePin(n + i).color }));

	if (q.has('saved')) for (const n of [1, 6]) void library.save(samplePin(n));
	if (['picker', 'actions'].includes(q.get('view') ?? '')) {
		void library.createCollection('Kitchen', [samplePin(1), samplePin(2)]);
		void library.createCollection('Film posters', [samplePin(3)]);
	}

	Object.assign(globalThis, {
		__kit: {
			calls,
			toast,
			get list() { return list; },
			leave: () => (view = 'nothing'),
			back() {
				list = make();
				view = 'grid';
			},
			save: (n: number) => library.save(samplePin(n)),
			choose: () => (view = 'choose')
		}
	});
</script>

<svelte:head><title>Kit</title></svelte:head>

{#if view === 'home'}
	<Header title="Home">
		{#snippet actions()}<IconButton name="settings" label="Open settings" />{/snippet}
	</Header>
	<main>
		<TabRow
			label="Sources"
			active={tab}
			onselect={(k) => (tab = k)}
			tabs={['All', 'gardens', 'film posters', 'ceramics', 'Studio Alder'].map((label) => ({ key: label.toLowerCase(), label }))}
		>
			{#snippet end()}<Button kind="quiet">Edit</Button>{/snippet}
		</TabRow>
		<PinGrid {list} />
	</main>
	<BottomBar active={place} onselect={(p) => (place = p)} />
{:else if view === 'grid' || view === 'choose'}
	<PullRefresh onrefresh={() => list.refresh()}>
		<Header title="Grid" sticky back />
		<main>
			<PinGrid
				{list}
				screenKey={key}
				onopen={q.has('stay') ? () => {} : undefined}
				selected={view === 'choose' ? picked : null}
				onselect={(p) => {
					const next = new Set(picked);
					if (!next.delete(p.id)) next.add(p.id);
					picked = next;
				}}
			/>
		</main>
	</PullRefresh>
{:else if view === 'nothing'}
	<main><h1>Elsewhere</h1></main>
{:else if view === 'search'}
	<main class="page">
		<h1 class="only-spoken">Search</h1>
		<div class="space"><Field type="search" label="Search pictures" bind:value={text} placeholder="Search" /></div>
		<h2 class="type-section">Suggestions</h2>
		{#each words as w (w)}
			<Row title={w} icon="search" onclick={() => {}}>
				{#snippet words()}{text}<b>{w.slice(text.length)}</b>{/snippet}
			</Row>
		{/each}
		<div class="head"><h2 class="type-section">Recent</h2><Button kind="quiet">Clear</Button></div>
		{#each ['small garden paths', 'film posters 1970s', 'linen shirts'] as w (w)}
			<Row title={w} onclick={() => {}}>
				{#snippet end()}<IconButton name="close" size={18} label="Remove {w}" />{/snippet}
			</Row>
		{/each}
	</main>
	<BottomBar active="search" onselect={() => {}} />
{:else if view === 'detail'}
	<main>
		<div class="hero">
			<Picture set={pin.image} use="detail" alt={pin.alt} color={pin.color} ratio={1.2} />
			<div class="float"><IconButton name="back" label="Go back" over /><IconButton name="more" label="More" over /></div>
		</div>
		<div class="page">
			<div class="act">
				<Button kind="main" icon="save" wide>Save</Button>
				<IconButton name="download" label="Download picture" /><IconButton name="share" label="Share picture" />
			</div>
			<h1 class="type-heading">{pin.title}</h1>
			<p><b>Studio Alder</b> in <b>Spring table</b></p>
			<h2 class="type-section">More like this</h2>
		</div>
		<PinGrid {list} />
	</main>
{:else if view === 'library'}
	<Header title="Library">
		{#snippet actions()}
			<IconButton name="search" label="Search the library" /><IconButton name="settings" label="Open settings" />
		{/snippet}
	</Header>
	<main class="page">
		<div class="cols">
			<BoardTile name="All saved" sub="248 pins" covers={covers(1)} href="/library/all" />
			<BoardTile name="Kitchen" sub="31 pins" covers={covers(4)} href="/library/1" />
			<BoardTile name="Film posters" sub="2 pins" covers={covers(5).slice(0, 2)} href="/library/2" />
			<BoardTile name="Balcony" sub="1 pin" covers={covers(6).slice(0, 1)} href="/library/3" />
			<BoardTile name="Nothing yet" sub="No pins" covers={[]} href="/library/4" />
		</div>
		<Button wide>New collection</Button>
		<div class="space">
			<Row title="Recently viewed" href="/library/recent" />
			<PersonRow person={{ username: 'alder', name: 'Studio Alder', avatar: null }} />
			<PersonRow person={{ username: 'birch', name: 'Birch', avatar: 'https://i.pinimg.com/75x75_RS/aa/birch.jpg' }}>
				{#snippet end()}<Button kind="quiet">Follow</Button>{/snippet}
			</PersonRow>
		</div>
	</main>
	<BottomBar active="library" onselect={() => {}} />
{:else if view === 'privacy'}
	<Header title="Privacy" back />
	<main class="page">
		<div class="note"><b>What leaves this phone</b><p>Searches and images go to Pinterest from your own internet address. Nothing goes to the makers of Pinfold.</p></div>
		<h2 class="type-section">Connection</h2>
		<Row title="Binternet instance" sub="Off" href="/settings/instance" />
		<h2 class="type-section">On this phone</h2>
		{#each [['Keep viewing history', 'Off. Nothing is recorded.'], ['Keep recent searches', 'Up to 20, only here'], ['App lock', 'Ask for screen lock when opening'], ['Hide in recent apps', 'Also blocks screenshots']] as [label, sub], i (label)}
			<Switch {label} {sub} checked={on[i]} onchange={(v) => (on[i] = v)} />
		{/each}
		<div class="space"><Button wide>Erase everything</Button></div>
	</main>
{:else if view === 'controls'}
	<Header title="Controls" back />
	<main class="page">
		<div class="icons">{#each Object.keys(ICONS) as name (name)}<span><Icon name={name as IconName} />{name}</span>{/each}</div>
		<div class="act wrap">
			<Button kind="main">Start</Button><Button>Plain</Button><Button kind="quiet">Quiet</Button><Button kind="danger">Delete collection</Button>
			<Button kind="main" busy>Saving</Button><Button disabled>Disabled</Button><Button icon="saved">Saved</Button>
		</div>
		<div class="space"><Field label="Name" value="Kitchen" hint="Up to 100 characters" /></div>
		<div class="space"><Field label="Address of the instance" type="url" value="http://bad" error="This address must start with https." /></div>
		<Switch label="Not available" checked={false} disabled onchange={() => {}} />
		<Row title="Chosen" checked onclick={() => {}} />
		<Row title="Delete" icon="delete" danger onclick={() => {}} />
		<Picture set={{ sizes: [{ url: '', w: 0, h: 0 }], original: null }} ratio={0.4} alt="Old pin" />
		<Picture set={{ sizes: [{ url: 'https://i.pinimg.com/404/a.jpg', w: 236, h: 100 }], original: null }} ratio={0.4} alt="Broken" />
	</main>
{:else if view === 'states'}
	<Header title="States" back />
	<main>
		{#each kinds as kind (kind)}
			<section data-kind={kind}>
				<State error={new ApiError(kind)} onretry={() => {}} />
				<State error={new ApiError(kind)} compact onretry={() => {}} />
			</section>
		{/each}
		<State empty={{ text: 'Pictures you save appear here.', action: 'Find something', href: '/search' }} />
		<State loading oncancel={() => {}} />
	</main>
{:else}
	<Header title="Sheets" back />
	<main class="page">
		<Button onclick={() => (open = true)}>Open</Button>
		<PinActions pin={view === 'actions' && open ? pin : null} onclose={() => (open = false)} />
		<CollectionPicker pin={view === 'picker' && open ? pin : null} onclose={() => (open = false)} />
		<LinkSheet url={view === 'link' && open ? (q.get('url') ?? pin.link) : null} onclose={() => (open = false)} />
		<Confirm
			open={view === 'confirm' && open}
			title="Delete Kitchen?"
			text="Its 31 pins stay in All saved."
			action="Delete collection"
			danger
			onconfirm={() => toast('Kitchen deleted', { label: 'Undo', run: () => toast('Kitchen is back') })}
			onclose={() => (open = false)}
		/>
	</main>
{/if}

<style>
	.page {
		padding: 0 16px 24px;
	}
	.space {
		padding-block: 12px;
	}
	h2 {
		margin-top: 16px;
		padding-block: 4px;
	}
	.head,
	.act {
		display: flex;
		align-items: center;
		gap: 4px;
	}
	.head {
		justify-content: space-between;
		margin-top: 12px;
	}
	.head h2 {
		margin: 0;
	}
	.wrap {
		flex-wrap: wrap;
		gap: 8px;
	}
	.hero {
		position: relative;
		margin-bottom: 12px;
	}
	.float {
		position: absolute;
		inset: calc(8px + var(--safe-top)) 8px auto;
		display: flex;
		justify-content: space-between;
	}
	.hero + .page h1 {
		margin-top: 14px;
	}
	.cols {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 16px 12px;
		padding: 8px 0 16px;
	}
	.note {
		margin-top: 4px;
		padding: 14px 16px;
		border-radius: 10px;
		background: var(--sunk);
	}
	b {
		font-weight: 650;
	}
	.icons {
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		gap: 12px;
		margin-bottom: 16px;
		font-size: 0.6875rem;
	}
	.icons span {
		display: grid;
		justify-items: center;
		gap: 4px;
	}
</style>
