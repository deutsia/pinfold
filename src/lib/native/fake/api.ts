import bestPins from '../../../../tests/harness/fixtures/best_pins_topic.json';
import board from '../../../../tests/harness/fixtures/board.json';
import boardFeed from '../../../../tests/harness/fixtures/board_feed.json';
import sectionPins from '../../../../tests/harness/fixtures/board_section_pins.json';
import sections from '../../../../tests/harness/fixtures/board_sections.json';
import invalidResource from '../../../../tests/harness/fixtures/error_invalid_resource_404.json';
import loginRequired from '../../../../tests/harness/fixtures/error_login_required_412.json';
import pinNotFound from '../../../../tests/harness/fixtures/error_pin_not_found_404.json';
import interest from '../../../../tests/harness/fixtures/interest.json';
import pinDetail from '../../../../tests/harness/fixtures/pin_detail.json';
import pinVideo from '../../../../tests/harness/fixtures/pin_detail_video.json';
import related from '../../../../tests/harness/fixtures/related_pins.json';
import searchBoards from '../../../../tests/harness/fixtures/search_boards.json';
import searchCarousel from '../../../../tests/harness/fixtures/search_carousel.json';
import searchGif from '../../../../tests/harness/fixtures/search_gif.json';
import searchFirst from '../../../../tests/harness/fixtures/search_pins_first_page.json';
import searchNext from '../../../../tests/harness/fixtures/search_pins_next_page.json';
import searchUsers from '../../../../tests/harness/fixtures/search_users.json';
import searchVideos from '../../../../tests/harness/fixtures/search_videos.json';
import typeahead from '../../../../tests/harness/fixtures/typeahead.json';
import userBoards from '../../../../tests/harness/fixtures/user_boards.json';
import userPins from '../../../../tests/harness/fixtures/user_pins.json';
import userPinsWrong from '../../../../tests/harness/fixtures/user_pins_wrong_field_set.json';
import userProfile from '../../../../tests/harness/fixtures/user_profile.json';
import type { CannedReply } from './control.ts';

type Json = Record<string, unknown>;
type Item = { type?: string | null; id?: string | null };

const PAGE = 12;
const PAGES = 90;
/** Words that make the fake search answer something special. */
export const SPECIAL = { empty: 'nothing', gif: 'gif', carousel: 'carousel' };

const json = (body: unknown, status = 200): CannedReply => ({
	status,
	contentType: 'application/json; charset=utf-8',
	body: JSON.stringify(body)
});

function copyWithNewId(item: Item, n: number): Item {
	const id = item.id ?? '';
	return { ...item, id: /^\d+$/.test(id) ? String(BigInt(id) + BigInt(n)) : `${id}${n}` };
}

/** The fixtures hold a few items each. Pages are filled with copies under new ids, so lists can be scrolled. */
function page(fixture: unknown, bookmark: string, continued: unknown = fixture): CannedReply {
	const number = bookmark === '' ? 1 : Number(/^fake-(\d+)$/.exec(bookmark)?.[1] ?? NaN);
	if (!Number.isInteger(number)) return json(invalidResource, 404);
	const reply = structuredClone(number === 1 ? fixture : continued) as { resource_response: Json };
	const response = reply.resource_response;
	const data = response.data as Item[] | { results: Item[] };
	const source = Array.isArray(data) ? data : data.results;
	const real = source.filter((i) => i.type !== 'story' && i.id);
	const items = number === 1 ? [...source] : [];
	const have = items.length - (number === 1 ? source.length - real.length : 0);
	for (let k = have; real.length > 0 && k < PAGE; k++) {
		items.push(copyWithNewId(real[k % real.length], number * 1000 + k));
	}
	response.data = Array.isArray(data) ? items : { ...data, results: items };
	response.bookmark = number >= PAGES ? '-end-' : `fake-${number + 1}`;
	return json(reply);
}

function empty(): CannedReply {
	const reply = structuredClone(searchNext) as unknown as { resource_response: Json };
	reply.resource_response.data = { results: [] };
	reply.resource_response.bookmark = '-end-';
	return json(reply);
}

function pin(id: string): CannedReply {
	if (!/^\d{1,25}$/.test(id) || id === '404') return json(pinNotFound, 404);
	const video = id === pinVideo.resource_response.data.id;
	const reply = structuredClone(video ? pinVideo : pinDetail) as { resource_response: { data: Item } };
	reply.resource_response.data.id = id;
	return json(reply);
}

export function apiReply(url: URL): CannedReply {
	const resource = /^\/resource\/(\w+)\/get\/$/.exec(url.pathname)?.[1] ?? '';
	let options: Json;
	try {
		options = (JSON.parse(url.searchParams.get('data') ?? '') as { options: Json }).options ?? {};
	} catch {
		return { status: 403, contentType: 'text/plain', body: 'Invalid Resource Request' };
	}
	const text = (key: string) => (typeof options[key] === 'string' ? (options[key] as string) : '');
	const bookmark = Array.isArray(options.bookmarks) ? String(options.bookmarks[0] ?? '') : '';

	switch (resource) {
		case 'BaseSearchResource':
			if (text('query') === SPECIAL.empty) return empty();
			switch (text('scope')) {
				case 'videos':
					return page(searchVideos, bookmark);
				case 'boards':
					return page(searchBoards, bookmark);
				case 'users':
					return page(searchUsers, bookmark);
				default:
					if (text('query') === SPECIAL.gif) return page(searchGif, bookmark);
					if (text('query') === SPECIAL.carousel) return page(searchCarousel, bookmark);
					return page(searchFirst, bookmark, searchNext);
			}
		case 'AdvancedTypeaheadResource':
			return json(typeahead);
		case 'PinResource':
			return pin(text('id'));
		case 'RelatedPinFeedResource':
			return /^\d{1,25}$/.test(text('pin')) ? page(related, bookmark) : json(pinNotFound, 404);
		case 'UserResource':
			return json(userProfile);
		case 'BoardsFeedResource':
			return page(userBoards, bookmark);
		case 'UserPinsResource':
			return text('field_set_key') === 'mobile_grid_item' ? page(userPins, bookmark) : json(userPinsWrong);
		case 'BoardResource':
			return json(board);
		case 'BoardFeedResource':
			return page(boardFeed, bookmark);
		case 'BoardSectionsResource':
			return json(sections);
		case 'BoardSectionPinsResource':
			return page(sectionPins, bookmark);
		case 'InterestResource':
			return json(interest);
		case 'BestPinsFeedAltResource':
			return json(bestPins);
		case 'RelatedModulesResource':
			return json(loginRequired, 412);
		default:
			return json(invalidResource, 404);
	}
}
