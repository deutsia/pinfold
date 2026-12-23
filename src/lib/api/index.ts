// Stand-in from W0 with the agreed signatures. J1 replaces the bodies.
import { ApiError, type Board, type BoardSection, type Page, type Pin, type PinId, type Profile } from './types.ts';

export * from './types.ts';

export interface Opts { signal?: AbortSignal; cursor?: string | null }
export interface Topic { id: string | null; name: string }

const missing = (): Promise<never> => Promise.reject(new ApiError('unreadable'));

export function searchPins(_q: string, _o?: Opts & { videosOnly?: boolean }): Promise<Page<Pin>> { return missing(); }
export function searchBoards(_q: string, _o?: Opts): Promise<Page<Board>> { return missing(); }
export function searchPeople(_q: string, _o?: Opts): Promise<Page<Profile>> { return missing(); }
export function suggest(_term: string, _o?: Opts): Promise<string[]> { return missing(); }
export function getPin(_id: PinId, _o?: Opts): Promise<Pin> { return missing(); }
export function getRelated(_pin: Pin, _o?: Opts): Promise<Page<Pin>> { return missing(); }
export function getBoard(_username: string, _slug: string, _o?: Opts): Promise<Board> { return missing(); }
export function getBoardPins(_boardId: string, _o?: Opts): Promise<Page<Pin>> { return missing(); }
export function getBoardSections(_boardId: string, _o?: Opts): Promise<BoardSection[]> { return missing(); }
export function getSectionPins(_sectionId: string, _o?: Opts): Promise<Page<Pin>> { return missing(); }
export function getProfile(_username: string, _o?: Opts): Promise<Profile> { return missing(); }
export function getProfileBoards(_username: string, _o?: Opts): Promise<Page<Board>> { return missing(); }
export function getProfilePins(_username: string, _o?: Opts): Promise<Page<Pin>> { return missing(); }
export function getTopicPins(_topic: Topic, _o?: Opts): Promise<Page<Pin>> { return missing(); }
