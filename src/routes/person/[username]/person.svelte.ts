import { getProfile, getProfileBoards, getProfilePins } from '$lib/api/index.ts';
import type { Board, PersonRef, Pin, Profile } from '$lib/api/types.ts';
import { follows, personKey } from '$lib/data/follows.svelte.ts';
import { leftOut, pagedList, type FullPagedList, type Snapshot } from '$lib/list/index.ts';
import { takePerson } from '$lib/passed.ts';
import { needsAccount, renewed } from '../../board/shared.ts';
import { Single } from '../../board/single.svelte.ts';
import type { Model } from '../../board/visit.ts';

export type Tab = 'boards' | 'pins';

export class PersonModel implements Model {
	readonly username: string;
	readonly details: Single<Profile>;
	boards = $state.raw<FullPagedList<Board>>(this.#makeBoards());
	pins = $state.raw<FullPagedList<Pin>>(this.#makePins());
	tab = $state<Tab>('boards');
	/** The board that was opened last, for the focus on the way back. */
	#opened: string | null = null;

	readonly #before: PersonRef | null;
	/** The user chose the tab, so it does not change by itself any more. */
	#chosen = false;

	constructor(username: string) {
		this.username = username;
		const key = personKey(username);
		const follow = follows.list.find((f) => f.key === key);
		this.#before = takePerson(username) ?? (follow?.kind === 'person' ? follow.person : null);
		this.details = new Single((signal) => getProfile(username, { signal }));
	}

	get profile(): Profile | null {
		return this.details.value;
	}
	get person(): PersonRef | null {
		const p = this.profile;
		return p ? { username: p.username, name: p.name, avatar: p.avatar } : this.#before;
	}

	/** One "Try again" is enough for both. */
	#together(cursor: string | null) {
		if (cursor === null && this.details.error) void this.details.load();
	}
	#makeBoards(initial: Snapshot<Board> | null = null): FullPagedList<Board> {
		return pagedList<Board>({
			initial,
			load: (cursor, signal) => {
				this.#together(cursor);
				return getProfileBoards(this.username, { cursor, signal });
			}
		});
	}
	#makePins(initial: Snapshot<Pin> | null = null): FullPagedList<Pin> {
		return pagedList<Pin>({
			initial,
			leaveOut: leftOut,
			load: (cursor, signal) => {
				this.#together(cursor);
				return getProfilePins(this.username, { cursor, signal });
			}
		});
	}

	async start() {
		await Promise.all([this.details.start(), this.tab === 'boards' ? this.#startBoards() : undefined]);
	}
	async #startBoards() {
		await this.boards.start();
		const { items, phase, error } = this.boards;
		if (this.#chosen || items.length > 0) return;
		// Nothing to see here, but the pins may well work. After any other failure they would fail too.
		const boardsOnly = error && (needsAccount(error) || error.kind === 'unreadable' || error.kind === 'not-found');
		if (phase === 'end' || boardsOnly) this.tab = 'pins';
	}
	select(tab: Tab) {
		this.#chosen = true;
		this.tab = tab;
		const list = tab === 'boards' ? this.boards : this.pins;
		// An instance was on when this was asked for, and may have been turned off since.
		if (list.error?.kind === 'not-on-route') void list.retry();
		else if (tab === 'boards') void list.start();
	}
	open(board: Board) {
		this.#opened = board.id;
	}
	takeOpened(): string | null {
		const id = this.#opened;
		this.#opened = null;
		return id;
	}
	async refresh() {
		await Promise.all([this.details.load(), (this.tab === 'boards' ? this.boards : this.pins).refresh()]);
	}
	pause() {
		this.details.pause();
		this.boards = renewed(this.boards, (s) => this.#makeBoards(s));
		this.pins = renewed(this.pins, (s) => this.#makePins(s));
	}
}
