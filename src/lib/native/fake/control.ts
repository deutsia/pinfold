import type { CutShort, Incoming } from '../device.ts';
import type { NativeCode, PlayerCode, StoreCode } from '../errors.ts';
import type { RequestKind, RouteState, RouterCode } from '../router.ts';
import type { Ns, Op } from '../store.ts';

export interface CannedReply {
	status: number;
	contentType?: string;
	body?: string;
	location?: string | null;
}

/** Set as `globalThis.__pinfoldSeed` before the app loads to choose the starting state. */
export interface FakeSeed {
	route?: Partial<Pick<RouteState, 'config' | 'blocked'>>;
	store?: Op[];
}

/**
 * The switches tests use to steer the fakes. In a browser it is `window.__pinfold`.
 * Every failure stays until it is set back to null.
 */
export interface FakeControl {
	router: {
		delayMs: number;
		/** getRoute() answers only after this. */
		routeWaits: Promise<unknown> | null;
		/** A change of the route takes effect only after this. */
		changeWaits: Promise<unknown> | null;
		/** Reject every request with this code. */
		failWith: RouterCode | null;
		/** Answer every request with this instead of a fixture. */
		reply: CannedReply | null;
		/** Decides per request. Returning null falls through to the fixtures. */
		handler: ((r: { kind: RequestKind; url: URL }) => CannedReply | RouterCode | null) | null;
		/** Result of testRoute. */
		testCode: RouterCode | null;
		/** The instances that testRoute() asked. */
		readonly tested: string[];
		readonly requests: { kind: RequestKind; url: string }[];
		readonly prefetched: string[];
		cacheBytes: number;
		/** Pictures that were kept count as copies on the phone, others as sent by the instance the first time. */
		readonly kept: { urls: string[]; all?: boolean }[];
		/** What renew() was asked for, and whether it says that the copy has changed. */
		readonly renewed: string[];
		renews: boolean;
	};
	store: {
		failWrites: StoreCode | null;
		failReads: StoreCode | null;
		/** Writes are done once this resolves. */
		writeWaits: Promise<unknown> | null;
		dump(): Record<Ns, Record<string, string>>;
	};
	device: {
		/** How long saveMedia takes. */
		slowMs: number;
		failWith: NativeCode | null;
		/** What importFile returns. Null = the user cancelled. */
		importText: string | null;
		exportSaved: boolean;
		/** Videos have no file, as when Pinterest refuses the address. */
		noVideoFile: boolean; sdk: number;
		readonly calls: { method: string; args: unknown }[];
		emitIncoming(i: Incoming): void;
		/** Android ended the app behind the file dialog. */
		emitCutShort(c: CutShort): void;
		/** The user picks another language for the app. 'en-XA' and 'ar-XB' are the test languages. */
		setLanguage(tag: string): void;
	};
	player: { failWith: PlayerCode | null; readonly played: string[] };
	/** Back to a fresh, seeded state. */
	reset(): void;
}

export function nativeError(code: NativeCode): Error & { code: NativeCode } {
	return Object.assign(new Error(code), { code });
}

export function readSeed(): FakeSeed {
	return (globalThis as { __pinfoldSeed?: FakeSeed }).__pinfoldSeed ?? {};
}

export const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
