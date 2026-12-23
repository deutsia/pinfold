import { readFileSync } from 'node:fs';
import { ApiError } from '../../src/lib/api/index.ts';
import { fakes } from '../../src/lib/native/fake/index.ts';
import type { RequestKind } from '../../src/lib/native/index.ts';

const DIR = new URL('../harness/fixtures/', import.meta.url);
export const text = (name: string) => readFileSync(new URL(name, DIR), 'utf8');

/** Answers every request with this body and nothing the fake would add. */
export function answer(body: unknown, status = 200): void {
	const plain = typeof body === 'string' ? body : JSON.stringify(body);
	fakes.router.reply = { status, contentType: 'application/json', body: plain };
}
export const answerFile = (name: string, status = 200) => answer(text(name), status);
export const frame = (data: unknown, bookmark?: string) => ({
	resource_response: { status: 'success', code: 0, http_status: 200, data, bookmark }
});

export async function failureOf(p: Promise<unknown>): Promise<ApiError> {
	const e = await p.then(() => null, (reason: unknown) => reason);
	if (!(e instanceof ApiError)) throw new Error(`expected an ApiError, got ${String(e)}`);
	return e;
}
export const kindOf = async (p: Promise<unknown>) => (await failureOf(p)).kind;

export interface Sent { kind: RequestKind; url: URL; resource: string; source: string; options: Record<string, unknown> }
export function sent(index = -1): Sent {
	const { kind, url: raw } = fakes.router.requests.at(index)!;
	const url = new URL(raw);
	const data = url.searchParams.get('data');
	return {
		kind,
		url,
		resource: /^\/resource\/(\w+)\/get\/$/.exec(url.pathname)?.[1] ?? '',
		source: url.searchParams.get('source_url') ?? '',
		options: data ? JSON.parse(data).options : {}
	};
}
