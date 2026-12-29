export type Ns = 'pin' | 'collection' | 'follow' | 'hidden' | 'recent' | 'history' | 'feed' | 'setting' | 'meta';
export interface Row { k: string; v: string }                 // v is JSON
export interface Op { ns: Ns; k: string; v: string | null }   // null deletes
/** A change too large for one message. Its parts come one after another, and with the last one all of it is written. */
export interface Part { part: number; parts: number }
export interface StorePlugin {
	/** Rows ordered by k, at most limit (default 500), with k > after. */
	read(o: { ns: Ns; after?: string; limit?: number }): Promise<{ rows: Row[] }>;
	/** One transaction, also in several parts. Resolves only after commit. Rejects STORAGE_FULL or STORAGE_ERROR and changes nothing. */
	write(o: { ops: Op[] } & Partial<Part>): Promise<void>;
	clear(o: { ns: Ns[] }): Promise<void>;
	size(): Promise<{ bytes: number }>;
}
