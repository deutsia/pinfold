export type PinId = string;

/** url is always the original https pinimg address. Never one at an instance. w/h are 0 when unknown. */
export interface ImageRef { url: string; w: number; h: number }
export interface ImageSet {
	/** ascending by width, at least one entry */
	sizes: ImageRef[];
	original: ImageRef | null;
}
export interface VideoRef { url: string; type: 'mp4' | 'hls'; durationMs: number; w: number; h: number }
export interface PersonRef { username: string; name: string; avatar: string | null }
export interface BoardRef { id: string | null; name: string; username: string; slug: string }

export interface Pin {
	id: PinId;
	title: string;
	description: string;
	alt: string;
	image: ImageSet;
	/** empty unless the pin has 2 or more pictures; then slides[0] is the cover */
	slides: ImageSet[];
	gif: ImageRef | null;
	video: VideoRef | null;
	/** always #rrggbb */
	color: string;
	/** http/https to a public host, else null */
	link: string | null;
	board: BoardRef | null;
	author: PersonRef | null;
	createdAt: string | null;
	aiMarked: boolean;
	shopping: boolean;
	/** words for "more like this" */
	tags: string[];
}
export interface Board {
	id: string; name: string; description: string;
	username: string; slug: string;
	pinCount: number; sectionCount: number;
	/** Up to three. The first one is the cover. */
	covers: string[]; owner: PersonRef | null;
}
export interface BoardSection { id: string; name: string; pinCount: number }
export interface Profile {
	username: string; name: string; avatar: string | null; bio: string;
	followers: number; pinCount: number; boardCount: number;
}
export interface Page<T> { items: T[]; next: string | null }

export type FailureKind =
	| 'offline'          // no network at all
	| 'route-down'       // the instance, or the app that leads to it, did not answer
	| 'route-blocked'    // the instance setting is damaged or missing
	| 'not-on-route'     // an instance cannot do this
	| 'refused'          // 403, 429, bot check, login wall
	| 'not-found'
	| 'unreadable'       // answered, but not in a form we know
	| 'timeout'
	| 'cancelled';
export class ApiError extends Error {
	constructor(readonly kind: FailureKind, readonly status = 0, readonly retryAfterMs = 0) { super(kind); }
}
