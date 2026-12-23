// What the screen before already knows, so that a board or a profile starts with its name instead of an empty page.
import type { Board, PersonRef } from './api/types.ts';

let passedBoard: Board | null = null;
let passedPerson: PersonRef | null = null;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export const passBoard = (board: Board) => void (passedBoard = board);
export const passPerson = (person: PersonRef) => void (passedPerson = person);
export const takeBoard = (username: string, slug: string) =>
	passedBoard && same(passedBoard.username, username) && same(passedBoard.slug, slug) ? passedBoard : null;
export const takePerson = (username: string) =>
	passedPerson && same(passedPerson.username, username) ? passedPerson : null;
