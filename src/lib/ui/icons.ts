/** Drawn on a 24 grid with a 1.75 line and round ends. `fold` is the only part that is ever filled. */
export const ICONS = {
	home: { d: 'M4 11 12 4l8 7M6 9.5V20h12V9.5M10 20v-6h4v6' },
	search: { d: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.5 15.5 20 20' },
	library: { d: 'M5 4v16M9 4v16M13 4h6v16h-6z' },
	back: { d: 'M19 12H5M11 6l-6 6 6 6', mirror: true },
	close: { d: 'M6 6l12 12M18 6 6 18' },
	more: { d: 'M12 5.5v.01M12 12v.01M12 18.5v.01', width: 2.75 },
	settings: { d: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M10.3 3.5h3.4l.5 2.4 1.6.9 2.3-.8 1.7 3-1.8 1.6v1.8l1.8 1.6-1.7 3-2.3-.8-1.6.9-.5 2.4h-3.4l-.5-2.4-1.6-.9-2.3.8-1.7-3L6 12.4v-1.8L4.2 9l1.7-3 2.3.8 1.6-.9z' },
	/** A picture, whose corner is folded once it is saved, like the pictures in lists. */
	save: { d: 'M4 4h16v16H4zM4 16l4.5-4.5 4 4L15 13l5 5' },
	saved: { d: 'M4 4h10l6 6v10H4zM4 16l4.5-4.5 4 4L15 13l5 5', fold: 'M14 4v6h6z' },
	download: { d: 'M12 4v11M7 10.5l5 5 5-5M5 20h14' },
	move: { d: 'M4 5v14h9M4 5h9v4M10 12h10M16 8l4 4-4 4', mirror: true },
	sort: { d: 'M7 5v14M4 16l3 3 3-3M13 7h7M13 12h5M13 17h3' },
	share: { d: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7' },
	'open-out': { d: 'M14 4h6v6M20 4l-9 9M10 6H5v13h13v-5' },
	play: { d: 'M7.5 4.5 19 12 7.5 19.5z' },
	pause: { d: 'M8.5 5v14M15.5 5v14' },
	sound: { d: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9.5a4 4 0 0 1 0 5M18 7a7.5 7.5 0 0 1 0 10' },
	muted: { d: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5' },
	expand: { d: 'M14 4h6v6M20 4l-6.5 6.5M10 20H4v-6M4 20l6.5-6.5' },
	check: { d: 'M5 12.5l4.5 4.5L19 7' },
	plus: { d: 'M12 5v14M5 12h14' },
	clock: { d: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 8v4.5l3 2' },
	file: { d: 'M6 3.5h8l4 4v13H6zM14 3.5v4h4' },
	down: { d: 'M7 10l5 5 5-5' },
	link: { d: 'M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.3 1.3M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.3-1.3' },
	next: { d: 'M9 5l7 7-7 7', mirror: true },
	edit: { d: 'M4.5 19.5l1-4.5L16 4.5l3.5 3.5L9 18.5zM13.5 7l3.5 3.5' },
	delete: { d: 'M4.5 7h15M9 7V4h6v3M6.5 7l1 13h9l1-13M10.5 11v5M13.5 11v5' },
	hide: { d: 'M9.5 6.3A9 9 0 0 1 12 6c5.5 0 9 6 9 6a16 16 0 0 1-2.6 3.2M6.2 7.8A15.5 15.5 0 0 0 3 12s3.5 6 9 6a9 9 0 0 0 4-.9M10 10a2.8 2.8 0 0 0 4 4M4.5 4.5l15 15' },
	block: { d: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M6.4 6.4l11.2 11.2' },
	refresh: { d: 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9M19.5 4.5V9H15' },
	copy: { d: 'M9 9h11v11H9zM15 9V4H4v11h5' }
} satisfies Record<string, { d: string; fold?: string; mirror?: boolean; width?: number }>;

export type IconName = keyof typeof ICONS;
