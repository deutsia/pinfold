<script lang="ts" module>
	/** The tile that was opened last, per screen, so that the focus can go back to it. */
	const openedFrom = new Map<string, string>();

	/** Pictures next to each other that belong under one heading, such as a month. */
	export interface Group { key: string; name: string; count: number }
</script>

<script lang="ts">
	import { language, t } from '../i18n/index.svelte.ts';
	import { onMount, tick, untrack, type Snippet } from 'svelte';
	import { goto } from '$app/navigation';
	import type { Pin, PinId } from '../api/types.ts';
	import { pickImage } from '../api/urls.ts';
	import { hidden } from '../data/hidden.svelte.ts';
	import { settings } from '../data/settings.svelte.ts';
	import { columnCount, layout, mounted, visible, type Box, type Layout } from '../list/layout.ts';
	import type { PagedList, PagedListExtras } from '../list/paged-list.svelte.ts';
	import { clearScreens, loadScreen, saveScreen } from '../list/screens.ts';
	import { Router } from '../native/index.ts';
	import Button from './Button.svelte';
	import { scrollRoot } from './image-queue.ts';
	import { focusIsLost } from './layer.ts';
	import PinActions from './PinActions.svelte';
	import PinTile from './PinTile.svelte';
	import { notSaved } from './pin-actions.ts';
	import { pinSize } from './pin-info.ts';
	import State from './State.svelte';
	import { fontScale, onFontScale } from './theme.ts';
	import { toast } from './toast.svelte.ts';

	interface Props {
		list: PagedList<Pin> & Partial<PagedListExtras<Pin>>;
		/** Default: opens /pin/<id> with the pin in the page state. */
		onopen?: (pin: Pin) => void;
		/** Default: opens the actions sheet. */
		onmenu?: (pin: Pin) => void;
		/** More rows for the default actions sheet. */
		menuExtra?: Snippet<[Pin]>;
		/** Key of the history entry. Items and position are kept for the way back; pass loadScreen(key) to pagedList. */
		screenKey?: string;
		empty?: { text: string; more?: string; print?: boolean; action?: string; onaction?: () => void; href?: string };
		/** False for the library and the history, which are never filtered. */
		filtered?: boolean;
		/** False where every picture is saved, so that marking them says nothing. */
		folds?: boolean;
		/** Set while choosing several pictures. */
		selected?: ReadonlySet<PinId> | null;
		onselect?: (pin: Pin) => void;
		/** Headings for the pictures, in list order. The counts add up to the whole list. They stay below --head. Without groups, --heading can say how tall one is that stands there. */
		groups?: Group[];
		/** Name of the list for screen readers. */
		label?: string;
	}
	let {
		list, onopen, onmenu, menuExtra, screenKey, empty = { text: t('list.empty') }, filtered = true, folds = true,
		selected = null, onselect, groups = [], label = t('list.pictures')
	}: Props = $props();

	const GAP = 8;
	const MARGIN = 8;
	const AHEAD = 1.5;
	const FAST = 3;

	let box: HTMLDivElement;
	let width = $state(0);
	let scale = $state(1);
	let probe = $state<HTMLElement>();
	let headHeight = $state(0);
	let indices = $state.raw<number[]>([]);
	let focused = $state<PinId | null>(null);
	let menuPin = $state.raw<Pin | null>(null);
	let news = $state('');

	const cols = $derived(columnCount(width, settings.current.tileSize, scale));
	/** What was hidden goes at once, and comes back with Undo. */
	const items = $derived(filtered ? list.items.filter(hidden.allows) : list.items);

	// Not reactive: the layout before this one, which a longer list can go on from.
	let before: { items: Pin[]; width: number; cols: number; grouped: boolean; layout: Layout } | null = null;
	const placed = $derived.by(() => {
		const old = before;
		const grouped = groups.length > 0;
		const goesOn =
			old !== null && !grouped && !old.grouped && old.width === width && old.cols === cols && old.items.length <= items.length &&
			old.items.every((p, i) => p.id === items[i].id);
		const sizes = goesOn && old ? [...old.items.map(() => ({ w: 0, h: 0 })), ...items.slice(old.items.length).map(pinSize)] : items.map(pinSize);
		const next = layout(sizes, { width, cols, gap: GAP, margin: MARGIN, groups: groups.map((g) => g.count), head: headHeight }, goesOn && old ? old.layout : undefined);
		before = { items, width, cols, grouped, layout: next };
		return next;
	});
	const tileWidth = $derived(placed.boxes[0]?.w ?? 0);

	const shown = $derived.by(() => {
		const inside = indices.filter((i) => i < items.length);
		const at = focused === null ? -1 : items.findIndex((p) => p.id === focused);
		if (at < 0 || inside.includes(at)) return inside;
		return at < (inside[0] ?? 0) ? [at, ...inside] : [...inside, at];
	});

	const tiles = $derived(shown.map((i) => ({ i, pin: items[i], b: placed.boxes[i] })));
	const sections = $derived.by(() => {
		let end = 0;
		return groups.map((g, n) => {
			const from = end;
			end += g.count;
			const top = placed.starts[n] ?? 0;
			const inside = tiles.filter(({ i }) => i >= from && i < from + g.count);
			return { ...g, from, top, height: (placed.starts[n + 1] ?? placed.height) - top, tiles: inside };
		});
	});

	let root: HTMLElement | null = null;
	let top = 0;
	/** The page may already be scrolled elsewhere when this grid goes away. */
	let lastScroll = 0;
	let height = 0;
	let lastTime = 0;
	let planned = 0;
	let settleTimer: ReturnType<typeof setTimeout>;
	const asked = new Set<string>();

	const scroller = () => root ?? document.scrollingElement ?? document.documentElement;

	/** Where the visible part of the page starts, measured from the top of the grid. */
	function measure() {
		const edge = root ? root.getBoundingClientRect().top : 0;
		height = root ? root.clientHeight : innerHeight;
		return edge - box.getBoundingClientRect().top;
	}

	function look() {
		planned = 0;
		// With another width the pictures are laid out anew first, and that needs the place from before.
		if (!box || box.clientWidth !== width) return;
		const now = performance.now();
		const was = top;
		top = measure();
		lastScroll = scroller().scrollTop;
		const speed = Math.abs(top - was) / Math.max(1, now - lastTime);
		lastTime = now;
		const next = mounted(placed, top, height);
		if (next.length !== indices.length || next.some((n, i) => n !== indices[i])) indices = next;
		if (speed < FAST) prefetch(top < was ? -1 : 1);
		if (list.items.length > 0 && top + (1 + AHEAD) * height > placed.height) void list.more();
	}
	function plan() {
		planned ||= requestAnimationFrame(look);
	}

	function prefetch(direction: 1 | -1) {
		const [from, to] = direction > 0 ? [top + height, top + (1 + AHEAD) * height] : [top - AHEAD * height, top];
		const urls: string[] = [];
		for (const i of visible(placed, from, to)) {
			if (indices.includes(i)) continue;
			const { url } = pickImage(items[i].image, tileWidth, devicePixelRatio || 1, 'tile', settings.current.lessData) ?? {};
			if (url && !asked.has(url)) {
				asked.add(url);
				urls.push(url);
			}
		}
		if (urls.length > 0) Router.prefetch({ urls }).catch(() => {});
	}

	function onscroll() {
		plan();
		// One more look when a fling has ended, for what was skipped while it was fast.
		clearTimeout(settleTimer);
		settleTimer = setTimeout(plan, 120);
	}

	/** Lays out for a new width or text size and keeps the first visible picture where it was. */
	async function resize(next: number) {
		if (next === width && fontScale() === scale) return;
		const at = top > 0 ? placed.boxes.findIndex((b) => b.y + b.h > top) : -1;
		const offset = at >= 0 ? placed.boxes[at].y - top : 0;
		scale = fontScale();
		width = next;
		if (at < 0) return plan();
		await tick();
		if (!box) return;
		scroller().scrollTop += placed.boxes[at].y - offset - measure();
		look();
	}

	onMount(() => {
		root = scrollRoot(box);
		scale = fontScale();
		width = box.clientWidth;
		const key = screenKey;
		const back = key ? loadScreen<Pin>(key) : null;
		const target = root ?? window;
		target.addEventListener('scroll', onscroll, { passive: true });
		window.addEventListener('resize', plan);
		const sizes = new ResizeObserver(() => void resize(box.clientWidth));
		sizes.observe(box);
		const stopText = onFontScale(() => void resize(box.clientWidth));

		void tick().then(() => {
			if (!box) return;
			if (back) {
				scroller().scrollTop = back.scrollTop;
				const at = items.findIndex((p) => p.id === back.topId);
				const b = placed.boxes[at];
				top = measure();
				// Another width than before, so the old position shows other pictures.
				if (b && back.scrollTop > 0 && (b.y > top + height || b.y + b.h < top)) scroller().scrollTop += b.y - top;
			}
			look();
			const opened = key ? openedFrom.get(key) : undefined;
			// The grid can be there once before its pictures are. The one that has them takes the focus.
			if (back && opened && items.some((p) => p.id === opened)) {
				openedFrom.delete(key!);
				focusTile(opened);
			}
		});
		void list.start();

		return () => {
			clearTimeout(settleTimer);
			cancelAnimationFrame(planned);
			target.removeEventListener('scroll', onscroll);
			window.removeEventListener('resize', plan);
			sizes.disconnect();
			stopText();
			if (!key || !list.snapshot) return;
			const first = placed.boxes.findIndex((b) => b.y + b.h > top);
			const s = list.snapshot(lastScroll, items[first]?.id ?? null);
			if (s) saveScreen(key, s);
		};
	});

	$effect(() => {
		void [scale, language.code];
		if (probe) headHeight = probe.offsetHeight;
	});
	$effect(() => {
		void placed;
		untrack(look);
	});
	// Pictures that are hidden, unsaved or added further up must not move the ones on the screen.
	let anchor: { id: PinId; y: number } | null = null;
	$effect.pre(() => {
		// A list from Pinterest that is loaded anew may start afresh.
		if (filtered) void [hidden.pins, hidden.people];
		else void items;
		untrack(() => {
			const now = before;
			if (!now || !box || top <= 0 || scroller().scrollTop <= 0) return;
			const stay = new Set(items.map((p) => p.id));
			const at = now.layout.boxes.findIndex((b, i) => b.y + b.h > top && stay.has(now.items[i].id));
			anchor = at < 0 ? null : { id: now.items[at].id, y: now.layout.boxes[at].y };
		});
	});
	$effect(() => {
		void items;
		untrack(() => {
			const at = anchor ? items.findIndex((p) => p.id === anchor?.id) : -1;
			if (anchor && at >= 0) scroller().scrollTop += placed.boxes[at].y - anchor.y;
			anchor = null;
		});
	});
	// The tile that has the focus can go, or get another button. Then its place has the focus, not the start of the page.
	const choosing = $derived(selected !== null);
	let heir: PinId | null = null;
	$effect.pre(() => {
		if (filtered) void [hidden.pins, hidden.people];
		else void items;
		void choosing;
		untrack(() => {
			heir = null;
			const old = before?.items ?? [];
			const at = focused === null ? -1 : old.findIndex((p) => p.id === focused);
			if (at < 0) return;
			const stay = new Set(items.map((p) => p.id));
			const active = document.activeElement;
			if (!stay.has(old[at].id)) heir = (old.slice(at).find((p) => stay.has(p.id)) ?? old.slice(0, at).findLast((p) => stay.has(p.id)))?.id ?? null;
			// Its menu may be open.
			else if (box?.contains(active) || active?.closest('[aria-modal]')) heir = focused;
		});
	});
	$effect(() => {
		void [items, choosing];
		const id = heir;
		heir = null;
		// A sheet that closes now gives the focus back first.
		if (id !== null) void tick().then(() => (focusIsLost() ? focusTile(id) : undefined));
	});
	// Neither must the message above them, when it comes or goes.
	let boxTop = 0;
	$effect.pre(() => {
		void list.error;
		untrack(() => (boxTop = box?.getBoundingClientRect().top ?? 0));
	});
	$effect(() => {
		void list.error;
		// Only once this grid has its place.
		if (top > 0) scroller().scrollTop += box.getBoundingClientRect().top - boxTop;
	});
	$effect(() => {
		// Ready for the next page: look again whether the end is still near.
		void list.phase;
		untrack(plan);
	});

	let counted = 0;
	$effect(() => {
		const n = list.items.length;
		if (counted > 0 && n > counted) news = t('list.morePictures', { count: n - counted });
		counted = n;
	});

	async function focusTile(id: PinId) {
		focused = id;
		await tick();
		box?.querySelector<HTMLElement>(`[data-pin="${CSS.escape(id)}"] .cover`)?.focus({ preventScroll: true });
	}

	function open(pin: Pin) {
		if (screenKey) openedFrom.set(screenKey, pin.id);
		if (onopen) onopen(pin);
		else void goto(`/pin/${encodeURIComponent(pin.id)}`, { state: { pin } });
	}
	const menu = (pin: Pin) => (onmenu ? onmenu(pin) : (menuPin = pin));

	function onfocusin(e: FocusEvent) {
		focused = (e.target as Element).closest<HTMLElement>('[data-pin]')?.dataset.pin ?? null;
	}

	/** What to say instead of "nothing found" when pictures came but none of them is shown. */
	const nothingShown = $derived.by(() => {
		const { hidden, ai, products } = list.leftOut;
		const off = (text: string, action: string, patch: { hideAi: false } | { hideShopping: false }) => ({
			text, action, onaction: () => void showLeftOut(patch)
		});
		if (ai > 0) return off(t('list.ai', { count: ai }), t('list.showAi'), { hideAi: false });
		if (products > 0) return off(t('list.products', { count: products }), t('list.showProducts'), { hideShopping: false });
		return hidden + list.items.length > 0 ? { text: t('list.allHidden'), action: t('list.seeHidden'), href: '/settings/hidden' } : null;
	});
	async function showLeftOut(patch: { hideAi: false } | { hideShopping: false }) {
		const r = await settings.set(patch);
		if (!r.ok) return toast(notSaved(r));
		clearScreens();
		await list.refresh();
	}

	/** The first column is where reading starts. */
	const left = (b: { x: number; w: number }) => (language.rtl ? width - b.x - b.w : b.x);
</script>

{#if list.error && items.length > 0}
	<State error={list.error} compact byHand onretry={() => list.retry()} />
{/if}
{#if list.refreshing}<span class="pf-wait refreshing"></span>{/if}

{#snippet tile(pin: Pin, b: Box, top: number, place: number, count: number)}
	<li
		style="width:{b.w}px;height:{b.h}px;transform:translate({left(b)}px,{b.y - top}px)"
		aria-posinset={place}
		aria-setsize={count}
	>
		<PinTile {pin} width={b.w} onopen={open} onmenu={menu} {folds} selected={selected && selected.has(pin.id)} {onselect} />
	</li>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="grid" bind:this={box} style:--heading={groups.length > 0 ? `${headHeight}px` : undefined} style:height="{items.length > 0 ? placed.height : 0}px" {onfocusin}>
	{#if groups.length > 0}
		<!-- All names are one line, so one of them says how tall each is before any is laid out. -->
		<div class="name type-section probe" aria-hidden="true" bind:this={probe}>0</div>
	{/if}
	{#if items.length > 0 && width > 0}
		{#if groups.length > 0}
			{#each sections as g (g.key)}
				<section style:top="{g.top}px" style:height="{g.height}px">
					<h2 class="name type-section">{g.name}</h2>
					{#if g.tiles.length > 0}
						<ul aria-label={g.name}>
							{#each g.tiles as { pin, b, i } (pin.id)}
								{@render tile(pin, b, g.top, i - g.from + 1, g.count)}
							{/each}
						</ul>
					{/if}
				</section>
			{/each}
		{:else}
			<ul aria-label={label}>
				{#each tiles as { pin, b, i } (pin.id)}
					{@render tile(pin, b, 0, i + 1, list.phase === 'end' ? items.length : -1)}
				{/each}
			</ul>
		{/if}
	{/if}
</div>

{#if items.length === 0}
	{#if list.phase === 'first'}
		<State loading oncancel={list.cancel} />
	{:else if list.error}
		<State error={list.error} onretry={() => list.retry()} />
	{:else if list.moreError}
		<State error={list.moreError} onretry={() => list.goOn()} />
	{:else if list.phase === 'more'}
		<State loading="line" oncancel={list.cancel} />
	{:else if list.refreshing && nothingShown}
		<State loading oncancel={list.cancel} />
	{:else if list.stalled}
		<State empty={nothingShown ?? { text: t('all.nothingSoFar') }} onmore={() => void list.goOn()} />
	{:else if list.phase === 'end'}
		<State empty={nothingShown ?? empty} />
	{/if}
{:else}
	<div class="end">
		{#if list.phase === 'more'}
			<span class="pf-wait"></span>
		{:else if list.moreError}
			<State error={list.moreError} compact onretry={() => list.goOn()} />
		{:else if list.stalled}
			<Button kind="plain" wide onclick={() => list.goOn()}>{t('all.lookForMore')}</Button>
		{/if}
	</div>
{/if}

<div class="only-spoken" role="status" aria-live="polite">{news}</div>

{#if !onmenu}
	<PinActions pin={menuPin} onclose={() => (menuPin = null)} canHide={filtered} extra={menuExtra} />
{/if}

<style>
	.grid {
		position: relative;
	}
	/* The browser would hold on to what stands below, so the page would jump past the pictures that are added and then
	   load more by itself. What stands above still keeps the place. */
	.grid,
	.grid ~ :global(*) {
		overflow-anchor: none;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	section {
		position: absolute;
		inset-inline: 0;
	}
	.name {
		position: sticky;
		top: var(--head, 0px);
		z-index: 1;
		padding: 8px 16px;
		overflow: hidden;
		background: var(--ground);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.probe {
		position: absolute;
		visibility: hidden;
	}
	li {
		position: absolute;
		top: 0;
		left: 0;
		contain: layout style;
	}
	.refreshing {
		margin: 0 8px 6px;
	}
	/* Always the same height, so that nothing jumps when a page arrives. */
	.end {
		min-height: 64px;
		padding: 24px 8px 16px;
	}
</style>
