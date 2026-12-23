import { readdirSync } from 'node:fs';
import { beforeEach, describe, expect, test } from 'vitest';
import * as api from '../../src/lib/api/index.ts';
import type { ImageRef, ImageSet, Pin } from '../../src/lib/api/index.ts';
import { mediaUrl, safeColor, safeLink } from '../../src/lib/api/urls.ts';
import { fakes } from '../../src/lib/native/fake/index.ts';
import { answer, answerFile, frame, kindOf, text } from './helpers.ts';

beforeEach(() => fakes.reset());

const ID = 'e1_AfqPShxisMQZ6ysjvahN';
const IMG = 'https://i.pinimg.com/736x/65/a2/17/65a217f1a2b3c4d5e6f7a8b9c0d1e2f3.jpg';
const raw = (change: object = {}) => ({
	type: 'pin', id: ID, images: { '736x': { url: IMG, width: 736, height: 1104 } }, ...change
});
async function parsed(change: object): Promise<Pin> {
	answer(frame([raw(change)]));
	return (await api.getBoardPins('5')).items[0];
}

function checkSet(set: ImageSet) {
	expect(set.sizes.length).toBeGreaterThan(0);
	expect(set.sizes.map((s) => s.w)).toEqual([...set.sizes.map((s) => s.w)].sort((a, b) => a - b));
	const refs: ImageRef[] = [...set.sizes, ...(set.original ? [set.original] : [])];
	for (const r of refs) {
		expect(mediaUrl(r.url)).not.toBe('');
		expect(r.w).toBeGreaterThan(0);
		expect(r.h).toBeGreaterThan(0);
	}
}
function checkPin(p: Pin) {
	expect(p.id).toMatch(/^(\d{1,25}|e1_[A-Za-z0-9_-]{10,200})$/);
	checkSet(p.image);
	p.slides.forEach(checkSet);
	expect(p.color).toBe(safeColor(p.color));
	if (p.link !== null) expect(p.link).toBe(safeLink(p.link));
	expect(p.author).toMatchObject({ username: 'example_user', name: 'Example User' });
	expect(p.board).toMatchObject({ username: 'example_user', slug: 'example-board', name: 'Example name' });
	expect(p.board!.id).toMatch(/^\d+$/);
	if (p.createdAt) expect(new Date(p.createdAt).toISOString()).toBe(p.createdAt);
}

const pinLists: [string, () => Promise<api.Page<Pin>>, number][] = [
	['search_pins_first_page', () => api.searchPins('a'), 2],
	['search_pins_next_page', () => api.searchPins('a'), 4],
	['search_pins_mobile_ua_no_orig', () => api.searchPins('a'), 1],
	['search_gif', () => api.searchPins('a'), 2],
	['search_carousel', () => api.searchPins('a'), 1],
	['search_videos', () => api.searchPins('a', { videosOnly: true }), 2],
	['related_pins', async () => api.getRelated({ id: '1' } as Pin), 2],
	['board_feed', () => api.getBoardPins('5'), 2],
	['board_section_pins', () => api.getSectionPins('5'), 2],
	['user_pins', () => api.getProfilePins('a'), 2],
	['best_pins_topic', () => api.getTopicPins({ id: '1', name: 'a' }), 2]
];
const others = [
	'pin_detail', 'pin_detail_video', 'board', 'user_profile', 'board_sections', 'search_boards', 'user_boards',
	'search_users', 'typeahead', 'user_pins_wrong_field_set', 'interest', 'ideas_page_v3GetTier1CandidatesQuery',
	'ideas_page_v3IdeasRootPageInterestsQuery', 'ideas_page_v3RootPageFeaturedBoardsQuery',
	// These have their own tests in requests.test.ts and instance.test.ts.
	'error_invalid_resource_404', 'error_login_required_412', 'error_pin_not_found_404', 'binternet_search_page1',
	'binternet_search_page2'
];

test('no fixture is left out', () => {
	const files = readdirSync(new URL('../harness/fixtures/', import.meta.url)).map((f) => f.replace(/\.\w+$/, ''));
	expect([...pinLists.map(([name]) => name), ...others].sort()).toEqual(files.sort());
});

test.each(pinLists)('%s: every pin is complete', async (name, load, count) => {
	answerFile(`${name}.json`);
	const page = await load();
	expect(page.items).toHaveLength(count);
	page.items.forEach(checkPin);
	const last = name === 'best_pins_topic' ? 'search:' : 'BOOKMARK_PLACEHOLDER';
	expect(page.next).toBe(last);
});

describe('pin fields', () => {
	test('a search result', async () => {
		answerFile('search_pins_first_page.json');
		const [shop, plain] = (await api.searchPins('a')).items;
		expect(shop).toMatchObject({
			title: 'Example title', description: 'Example description', alt: 'Example auto_alt_text', color: '#b9b5b2',
			link: 'https://example.com/page', createdAt: '2024-06-06T15:29:55.000Z', shopping: true, aiMarked: false,
			tags: ['2-bed Vaulted Cottage Floor Plan', 'Efficient Small House Design'], slides: [], gif: null, video: null
		});
		expect(shop.image.sizes.map((s) => [s.w, s.h])).toEqual([[236, 354], [474, 711], [736, 1104]]);
		expect(shop.image.original).toMatchObject({ w: 1200, h: 1800 });
		expect(shop.image.original!.url).toContain('/originals/');
		expect(shop.author!.avatar).toContain('/140x140_RS/');
		expect(plain).toMatchObject({ title: '', description: '', link: null, shopping: false });
		expect(plain.author!.avatar).toBeNull();
	});

	test('AI markers', async () => {
		answerFile('search_pins_next_page.json');
		expect((await api.searchPins('a')).items.map((p) => p.aiMarked)).toEqual([true, true, true, false]);
		// Values never seen on an AI picture, and things that only sound like it.
		for (const v of [null, 0, 1, '16', {}]) expect((await parsed({ digital_media_source_type: v })).aiMarked).toBe(false);
		expect((await parsed({ gen_ai_topics: ['home decor'] })).aiMarked).toBe(false);
	});

	test('a small picture has one entry per real width', async () => {
		answerFile('search_pins_next_page.json');
		const small = (await api.searchPins('a')).items[3];
		expect(small.image.sizes.map((s) => s.w)).toEqual([236, 334]);
		expect(small.image.sizes[1].url).toContain('/736x/');
	});

	test('without orig the original is unknown, not invented', async () => {
		answerFile('user_pins.json');
		const [pin] = (await api.getProfilePins('a')).items;
		expect(pin.image.original).toBeNull();
		expect(pin.title).toBe('Example grid_title');
	});

	test('GIF and a video that says is_video: false', async () => {
		answerFile('search_gif.json');
		const [gif, hls] = (await api.searchPins('a')).items;
		expect(gif.gif).toEqual({ url: gif.image.original!.url, w: 240, h: 240 });
		expect(gif.gif!.url).toMatch(/\.gif$/);
		expect(gif.video).toBeNull();
		expect(hls.gif).toBeNull();
		expect(hls.video).toMatchObject({ type: 'hls', durationMs: 7066 });
		expect(hls.video!.url).toMatch(/^https:\/\/v1\.pinimg\.com\/.*\.m3u8$/);
	});

	test('carousel', async () => {
		answerFile('search_carousel.json');
		const [pin] = (await api.searchPins('a')).items;
		expect(pin.slides).toHaveLength(2);
		expect(pin.slides[0]).toEqual(pin.image);
		expect(pin.slides[1].sizes.map((s) => s.w)).toEqual([236, 474, 564, 736]);
	});

	test('mp4 is preferred over hls', async () => {
		answerFile('search_videos.json');
		for (const p of (await api.searchPins('a', { videosOnly: true })).items) {
			expect(p.video!.type).toBe('mp4');
			expect(p.video!.durationMs).toBeGreaterThan(1000);
		}
		answerFile('pin_detail_video.json');
		const pin = await api.getPin('23292123064886823');
		checkPin(pin);
		expect(pin.video).toEqual({
			url: 'https://v1.pinimg.com/videos/iht/720p/c1/6b/92/c16b926e9e9daa3a015bbd607e4c39ec.mp4',
			type: 'mp4', durationMs: 103136, w: 1920, h: 1080
		});
		expect(pin.tags).toHaveLength(9);
	});

	test('pin detail leaves out the square and banner crops', async () => {
		answerFile('pin_detail.json');
		const pin = await api.getPin('23292123068924021');
		checkPin(pin);
		expect(pin.image.sizes.map((s) => s.w)).toEqual([236, 474, 564, 736]);
		expect(pin.video).toBeNull();
	});
});

describe('hostile and damaged pins', () => {
	test('colour and link attacks', async () => {
		const bad = await parsed({
			dominant_color: 'red;background-image:url(https://evil.example/x)',
			link: 'https://localhost/_capacitor_http_interceptor_?u=https%3A%2F%2Fevil.example'
		});
		expect(bad.color).toBe('#808080');
		expect(bad.link).toBeNull();
	});

	test('foreign media addresses are dropped', async () => {
		const evil = 'https://evil.example/t/pinimg.com.jpg';
		const p = await parsed({
			images: { '236x': { url: evil, width: 236, height: 1 }, '736x': { url: IMG, width: 736, height: 9 }, orig: { url: evil } },
			embed: { type: 'gif', src: 'https://evil.example/a.gif' },
			videos: { video_list: {
				V_720P: { url: 'https://evil.example/a.mp4' }, V_HLSV4: { url: 'https://v1.pinimg.com.evil.example/a.m3u8' },
				X: { url: 'http://v1.pinimg.com/a.mp4' }
			} },
			pinner: { username: 'bob', image_small_url: evil }
		});
		expect(p.image).toEqual({ sizes: [{ url: IMG, w: 736, h: 9 }], original: null });
		expect(p.gif).toBeNull();
		expect(p.video).toBeNull();
		expect(p.author).toEqual({ username: 'bob', name: 'bob', avatar: null });
		answer(frame([raw({ images: { '736x': { url: evil } } })]));
		expect(await kindOf(api.getBoardPins('5'))).toBe('unreadable');
	});

	test('fields of the wrong type are treated as missing', async () => {
		const p = await parsed({
			title: { format: 'x' }, description: 5, link: [], board: 'x', pinner: [], pin_join: { visual_annotation: [1, null, 'ok', 'ok'] },
			videos: [], embed: 'gif', carousel_data: { carousel_slots: { a: 1 } }, created_at: 'soon', shopping_flags: 'no'
		});
		expect(p).toMatchObject({
			title: '', description: '', link: null, board: null, author: null, tags: ['ok'], video: null, gif: null, slides: [],
			createdAt: null, shopping: false
		});
	});

	test('covers from a video, an idea page or a carousel', async () => {
		const thumbnail = IMG;
		const slot = (n: number) => ({ images: { '736x': { url: IMG.replace('65a217', `65a21${n}`), width: 736, height: 700 } } });
		const none = { images: undefined };
		expect((await parsed({ ...none, videos: { video_list: { V: { thumbnail, width: 10, height: 20 } } } })).image.sizes)
			.toEqual([{ url: IMG, w: 10, h: 20 }]);
		const block = { image: { images: { '736x': { url: IMG, width: 736, height: 1 }, originals: { url: IMG, width: 900, height: 2 } } } };
		expect((await parsed({ ...none, story_pin_data: { pages: [{ blocks: [{}, block] }] } })).image.original).toMatchObject({ w: 900 });
		const slides = await parsed({ ...none, carousel_data: { cover_index: 1, carousel_slots: [slot(1), slot(2), {}] } });
		expect(slides.slides.map((s) => s.sizes[0].url)).toEqual([slot(2), slot(1)].map((s) => s.images['736x'].url));
		expect(slides.image).toEqual(slides.slides[0]);
		expect((await parsed({ carousel_data: { carousel_slots: [slot(1)] } })).slides).toEqual([]);
	});
});

describe('lists', () => {
	test('the wrong field set is unreadable, not an empty profile', async () => {
		answerFile('user_pins_wrong_field_set.json');
		expect(await kindOf(api.getProfilePins('a'))).toBe('unreadable');
	});

	test('stories, adverts, repeats and single damaged pins are skipped', async () => {
		answer(frame([
			{ type: 'story', id: '1', story_type: 'shop_tab_upsell' }, raw({ id: '10', is_promoted: true }),
			raw({ id: '11', promoter: { id: '1' } }), raw({ id: '12', campaign_id: '9' }), raw({ id: '13', ad_match_reason: 1 }),
			raw({ id: '14', ad_match_reason: 0, campaign_id: '0', is_promoted: false }), raw({ id: '14' }), raw({ id: 'bad id' }),
			raw({ id: 15 }), null, 'x'
		], 'more'));
		const page = await api.getBoardPins('5');
		expect(page.items.map((p) => p.id)).toEqual(['14']);
		expect(page.next).toBe('more');
	});

	test('valid and empty', async () => {
		for (const data of [[], [{ type: 'story' }], [raw({ is_promoted: true })]]) {
			answer(frame(data, '-end-'));
			expect(await api.getBoardPins('5')).toEqual({ items: [], next: null });
			answer(frame({ results: data }, ''));
			expect(await api.searchPins('a')).toEqual({ items: [], next: null });
		}
		for (const data of [{}, 'x', { results: {} }]) {
			answer(frame(data));
			expect(await kindOf(api.searchPins('a'))).toBe('unreadable');
		}
	});

	test('boards: identity from the address, stories skipped', async () => {
		answerFile('user_boards.json');
		const { items } = await api.getProfileBoards('a');
		expect(items.map((b) => b.id)).toEqual(['23292191762118163', '23292191762113961']);
		answerFile('search_boards.json');
		const found = (await api.searchBoards('a')).items;
		expect(found).toHaveLength(2);
		for (const b of [...items, ...found]) {
			expect(b).toMatchObject({ username: 'example_user', slug: 'example-board', name: 'Example name' });
			expect(b.owner!.username).toBe('example_user');
			expect(b.pinCount).toBeGreaterThan(0);
			expect(b.covers).toHaveLength(3);
			expect(b.covers[0]).toContain('/474x/');
		}
		const board = { type: 'board', id: '7', name: 'Idées', url: '/bob/mes-id%C3%A9es/' };
		answer(frame([board, { ...board, id: '8', url: '/bob/' }, { ...board, id: '9', url: '/a/%/' }]));
		expect((await api.getProfileBoards('bob')).items).toEqual([{
			id: '7', name: 'Idées', description: '', username: 'bob', slug: 'mes-idées', pinCount: 0, sectionCount: 0,
			covers: [], owner: null
		}]);
	});

	test('board, sections, profile, people, suggestions', async () => {
		answerFile('board.json');
		expect(await api.getBoard('a', 'b')).toMatchObject({
			id: '23292191762110215', slug: 'example-board', pinCount: 588, sectionCount: 0, description: 'Example description'
		});
		answerFile('board_sections.json');
		expect(await api.getBoardSections('5')).toEqual([
			{ id: '4953224055441340577', name: 'Example title', pinCount: 69 },
			{ id: '4982154348787154344', name: 'Example title', pinCount: 0 }
		]);
		answerFile('user_profile.json');
		const profile = await api.getProfile('a');
		expect(profile).toMatchObject({
			username: 'example_user', name: 'Example User', bio: 'Example bio', followers: 1034271, pinCount: 774820, boardCount: 33
		});
		expect(profile.avatar).toContain('/280x280_RS/');
		// The fixture gives both people the same replaced name, and names are the identity.
		const people = JSON.parse(text('search_users.json'));
		people.resource_response.data.results[1].username = 'second_user';
		answer(people);
		const found = await api.searchPeople('a');
		expect(found.items.map((p) => [p.username, p.followers])).toEqual([['example_user', 3767], ['second_user', 12139]]);
		answerFile('typeahead.json');
		expect(await api.suggest('cott')).toEqual(['cotton blouse design', 'cottage cheese recipes', 'cotton suit designs']);
	});

	test('answers for another question are unreadable', async () => {
		answerFile('interest.json');
		expect(await kindOf(api.getPin('1'))).toBe('unreadable');
		expect(await kindOf(api.getProfile('a'))).toBe('unreadable');
		expect(await kindOf(api.getBoard('a', 'b'))).toBe('unreadable');
		expect(await kindOf(api.getBoardPins('1'))).toBe('unreadable');
		for (const page of ['GetTier1Candidates', 'IdeasRootPageInterests', 'RootPageFeaturedBoards']) {
			answerFile(`ideas_page_v3${page}Query.json`);
			expect(await kindOf(api.searchPins('a'))).toBe('unreadable');
		}
	});
});
