import { getBoard, getBoardPins, getBoardSections, getSectionPins } from '$lib/api/index.ts';
import type { Board, BoardRef, BoardSection, Pin } from '$lib/api/types.ts';
import { boardKey, follows } from '$lib/data/follows.svelte.ts';
import { leftOut, pagedList, type FullPagedList, type Snapshot } from '$lib/list/index.ts';
import { takeBoard } from '$lib/passed.ts';
import { renewed } from '../../shared.ts';
import { Single } from '../../single.svelte.ts';
import type { Model } from '../../visit.ts';

/** The tab that shows the whole board. */
export const ALL = '';

export class BoardModel implements Model {
	readonly username: string;
	readonly slug: string;
	readonly details: Single<Board>;
	readonly sections: Single<BoardSection[]>;
	section = $state(ALL);
	/** Null until the number of the board is known, which the pins are asked for with. */
	list = $state.raw<FullPagedList<Pin> | null>(null);

	/** From the screen before, or from what is followed. */
	readonly #before: Board | null;
	readonly #followed: BoardRef | null;
	readonly #lists = new Map<string, FullPagedList<Pin>>();

	constructor(username: string, slug: string) {
		this.username = username;
		this.slug = slug;
		this.#before = takeBoard(username, slug);
		const key = boardKey(username, slug);
		const follow = follows.list.find((f) => f.key === key);
		this.#followed = follow?.kind === 'board' ? follow.board : null;
		this.details = new Single((signal) => getBoard(username, slug, { signal }));
		this.sections = new Single((signal) => getBoardSections(this.id ?? '', { signal }));
		this.#open();
	}

	get board(): Board | null {
		return this.details.value ?? this.#before;
	}
	get id(): string | null {
		return this.board?.id ?? this.#followed?.id ?? null;
	}
	get name(): string | null {
		return this.board?.name ?? this.#followed?.name ?? null;
	}
	get ref(): BoardRef | null {
		const { id, name, username, slug } = this;
		return name === null ? null : { id, name, username: this.board?.username ?? username, slug: this.board?.slug ?? slug };
	}

	#make(section: string, initial: Snapshot<Pin> | null = null): FullPagedList<Pin> {
		return pagedList<Pin>({
			initial,
			leaveOut: leftOut,
			load: (cursor, signal) => {
				// One "Try again" is enough for both.
				if (cursor === null && this.details.error) void this.#loadDetails();
				return section === ALL ? getBoardPins(this.id ?? '', { cursor, signal }) : getSectionPins(section, { cursor, signal });
			}
		});
	}

	#open() {
		if (this.id === null) return;
		let list = this.#lists.get(this.section);
		if (!list) this.#lists.set(this.section, (list = this.#make(this.section)));
		this.list = list;
	}

	async #loadDetails() {
		await this.details.load();
		this.#arrived();
	}

	#arrived() {
		if (!this.list) this.#open();
		if ((this.details.value?.sectionCount ?? 0) > 0) void this.sections.start();
	}

	/** The pins are started by the grid that shows them. */
	async start() {
		await this.details.start();
		this.#arrived();
	}
	select(section: string) {
		this.section = section;
		this.#open();
	}
	retryDetails = () => this.#loadDetails();
	async refresh() {
		const list = this.list;
		await Promise.all([
			this.#loadDetails(),
			this.sections.value || this.sections.error ? this.sections.load() : undefined,
			list?.refresh()
		]);
	}
	pause() {
		this.details.pause();
		this.sections.pause();
		for (const [section, list] of this.#lists) this.#lists.set(section, renewed(list, (s) => this.#make(section, s)));
		this.#open();
	}
}
