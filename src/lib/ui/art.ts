// The app's own drawings: flat shapes on a 100 x 100 sheet, like cut paper. What matters stays 12 away from the edges,
// because a print can be higher or wider than that.

/** Path, colour, and the width of the line. Without a width the path is filled. */
type Shape = [d: string, color: string, line?: number];
export interface Drawing { ground: string; shapes: Shape[] }

const disc = (x: number, y: number, r: number, ry = r) => `M${x - r} ${y}a${r} ${ry} 0 1 0 ${r * 2} 0a${r} ${ry} 0 1 0 ${-r * 2} 0Z`;
const box = (x: number, y: number, w: number, h: number, r = 0) =>
	`M${x + r} ${y}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - 2 * r}q0 ${r} ${-r} ${r}h${-(w - 2 * r)}q${-r} 0 ${-r} ${-r}v${-(h - 2 * r)}q0 ${-r} ${r} ${-r}Z`;
/** From the bottom up, one path for all the petals of a colour. */
const petal = (x: number, y: number, dx: number, dy: number, w: number) => {
	const [px, py] = [(-dy * w) / Math.hypot(dx, dy), (dx * w) / Math.hypot(dx, dy)];
	const at = (t: number, s: number) => `${(x + dx * t + px * s).toFixed(1)} ${(y + dy * t + py * s).toFixed(1)}`;
	return `M${at(0, 0)}C${at(0.25, 1.35)} ${at(0.8, 1.35)} ${at(1, 0)}C${at(0.8, -1.35)} ${at(0.25, -1.35)} ${at(0, 0)}Z`;
};

const TERRA = '#7a4630', CLAY = '#c98f6b', CREAM = '#fbf5ea', NIGHT = '#2f4856', STEEL = '#5f7f92', MOSS = '#4e5b40', SAGE = '#8d9a78';
const PLUM = '#43365a', LILAC = '#7d6a92', BRICK = '#a35f5a', WINE = '#5d2c2a', GOLD = '#c7b04f', OLIVE = '#75631c', TEAL = '#6f8f86', PINE = '#36504a';

const SAND = '#f0d9c4', HAY = '#f3ebc4', SKY = '#cfdde2', MIST = '#d8cfe3', MINT = '#d4e2dc', BLUSH = '#eccfc9', STRAW = '#d9d3b8', OAT = '#efe6d8';

/** The rose of the launcher icon, in the accent colour. */
export const ROSE: Drawing = {
	ground: 'var(--sunk)',
	shapes: [
		['M50 51C52.8 61.6 52 70.7 47.4 82.3C46.2 85.6 46 88.9 46 92.2M47 83.1C46.6 77.3 44.5 74.9 41.2 72.8C32.9 74 27.2 69 23.8 61.6C33.8 60.8 43.7 63.2 41.2 72.8M47.4 82.3C50.3 77.3 53.6 74.9 57.3 73.2C56.9 64.9 63.5 63.2 74.3 61.2C72.6 69.9 67.7 74.9 57.3 73.2', 'var(--ink-2)', 2.3],
		['M30.9 40.5C25.9 34.7 25.5 28.5 28.2 22.7C30 16.5 32.5 13.8 37.5 14C41.6 14.3 43.7 14.4 46.6 12.4C49.9 9.5 53.2 9.5 56.5 12.1C59.8 14.3 63.5 14.4 65.2 20.2C68.5 28.1 63.5 31.8 57.7 32.8C53.6 33.6 51.5 34.7 49.3 37.6C42 33.5 39.1 29.3 39.5 25.2C40.2 19.4 45.3 17.3 50.3 17.9C55.7 18.6 58.4 21.9 56.9 26C55.2 30.6 46.6 30.6 46.6 26.2C46.8 23.5 49.9 23.1 51.5 24.5M27.2 26.2C20.7 27.8 18.9 31.8 21.2 34.9C23.4 38 27.2 39.4 30.9 40.5M65.9 21.4C68.9 17.3 74.7 18.6 77.2 23.9C79.7 31 75.1 37.2 66 41.7M35.5 28.5C35.5 38.4 41.2 39.3 47.8 43M64 37.2C61.9 43.4 57.7 48.8 50 51M30.9 40.5C24.7 38.8 19.8 40.9 19.9 45.4C20.4 50 27.2 47.3 31.7 50.4C35.5 52.9 36.7 56.6 42.9 56.4C47.8 56.2 50 53.7 50 51C49.1 44.2 38.8 43 30.9 40.5ZM50 51C60.2 49.2 62.7 45.9 66 42.2C69.8 38.8 74.7 35.9 78.4 38.6C81.7 41.7 79.7 45.4 75.5 46.7C69.8 48.3 68.5 49.2 65.2 52.5C61 56.2 55.2 55.4 50 51Z', 'var(--accent)', 2.3]
	]
};

/** One for each of the topics in lib/data/topics.ts, by name. */
export const ART: Record<string, Drawing> = {
	'interior design': {
		ground: SAND,
		shapes: [
			['M78 88V34', TERRA, 3], ['M66 36L71 18H85L90 36Z', GOLD], ['M69 88H87', TERRA, 3],
			['M22 78V88M56 78V88', TERRA, 4], [box(18, 34, 42, 40, 10), CLAY],
			[box(12, 52, 13, 28, 6), TERRA], [box(53, 52, 13, 28, 6), TERRA], [box(24, 60, 30, 19, 4), '#b5774f']
		]
	},
	recipes: {
		ground: HAY,
		shapes: [
			['M38 38C32 30 44 26 38 16M52 38C46 30 58 26 52 16M66 38C60 30 72 26 66 16', GOLD, 3.5],
			[disc(52, 50, 36, 9), CREAM], [disc(52, 51, 30, 6), CLAY], [disc(42, 50, 5, 2.6), MOSS], [disc(58, 52, 6, 2.6), BRICK],
			['M16 51C17 76 34 84 52 84S87 76 88 51C82 63 22 63 16 51Z', OLIVE]
		]
	},
	nature: {
		ground: STRAW,
		shapes: [
			[disc(69, 24, 10), CREAM], ['M0 50C28 34 60 62 100 44V100H0Z', SAGE], ['M0 66C30 48 62 78 100 62V100H0Z', MOSS], ['M0 82C30 68 64 92 100 80V100H0Z', '#343d2b']
		]
	},
	illustration: {
		ground: MIST,
		shapes: [
			[disc(66, 33, 17), GOLD], ['M0 78C24 66 70 90 100 74V100H0Z', PLUM],
			['M34 86C32 62 36 44 44 26', PLUM, 3.5],
			[petal(33, 74, -20, -13, 5) + petal(34, 60, -19, -15, 5) + petal(37, 46, -14, -17, 5) + petal(34, 70, 22, -10, 5) + petal(35, 57, 20, -12, 5) + petal(39, 42, 17, -13, 4.5) + petal(44, 28, 3, -17, 4.5), LILAC]
		]
	},
	outfits: {
		ground: BLUSH,
		shapes: [
			['M50 22V17C50 12 57 13 56 17', WINE, 2.4], ['M34 28L50 21L66 28', WINE, 2.4],
			['M37 27C42 35 58 35 63 27L68 30C67 38 63 44 62 50C66 62 75 74 78 86C62 91 38 91 22 86C25 74 34 62 38 50C37 44 33 38 32 30Z', BRICK], ['M38 47H62L63 53H37Z', WINE],
			[disc(38, 72, 2.4) + disc(50, 66, 2.4) + disc(62, 72, 2.4) + disc(44, 81, 2.4) + disc(56, 81, 2.4), BLUSH]
		]
	},
	animals: {
		ground: MINT,
		shapes: [
			['M24 50L23 18L43 33ZM76 50L77 18L57 33Z', PINE], ['M22 56C22 40 34 31 50 31S78 40 78 56S66 84 50 84S22 72 22 56Z', PINE],
			['M50 58C42 58 36 66 38 72C41 79 59 79 62 72C64 66 58 58 50 58Z', MINT], [disc(37, 52, 4.6, 5.6) + disc(63, 52, 4.6, 5.6), GOLD], [disc(37, 52, 1.7, 5) + disc(63, 52, 1.7, 5), '#17211f'],
			['M46 63H54L50 68Z', BRICK], ['M50 68V71M44 73Q47 75 50 71Q53 75 56 73', PINE, 1.8]
		]
	},
	architecture: {
		ground: SKY,
		shapes: [
			[box(14, 44, 22, 60), STEEL], [box(39, 22, 25, 80), NIGHT], [box(67, 54, 20, 50), STEEL],
			['M45 100V84Q51.5 74 58 84V100Z', SKY],
			[box(44, 30, 5, 8) + box(54, 30, 5, 8) + box(44, 45, 5, 8) + box(54, 45, 5, 8) + box(44, 60, 5, 8) + box(54, 60, 5, 8), GOLD],
			[box(19, 52, 12, 4) + box(19, 62, 12, 4) + box(19, 72, 12, 4) + box(72, 62, 10, 4) + box(72, 72, 10, 4), SKY]
		]
	},
	gardening: {
		ground: STRAW,
		shapes: [
			[petal(50, 62, 0, -48, 8) + petal(48, 62, -20, -39, 7.5) + petal(52, 62, 20, -39, 7.5), MOSS],
			[petal(47, 63, -31, -24, 7) + petal(53, 63, 31, -24, 7), SAGE],
			['M30 60H70L65 88H35Z', CLAY], [box(27, 56, 46, 9, 2), TERRA]
		]
	},
	photography: {
		ground: HAY,
		shapes: [
			[box(36, 24, 28, 16, 4), OLIVE], [box(14, 33, 72, 45, 8), OLIVE], [box(14, 44, 72, 23), '#5a4b14'],
			[disc(50, 55, 19), CREAM], [disc(50, 55, 14), NIGHT], [disc(50, 55, 7), STEEL], [disc(45, 50, 2.6), CREAM], [disc(77, 39, 2.6), GOLD]
		]
	},
	crafts: {
		ground: SKY,
		shapes: [
			['M12 72L40 46L88 72L50 88Z', NIGHT], ['M40 46L28 14L62 58Z', CREAM], ['M40 46L62 58L50 88L12 72Z', STEEL],
			['M62 58L90 34L80 68Z', CREAM], ['M90 34L93 44L85 42Z', BRICK], ['M40 46L50 88L62 58Z', '#89a4b3']
		]
	},
	travel: {
		ground: SAND,
		shapes: [
			[disc(80, 26, 7), CREAM], ['M0 86C30 74 66 92 100 80V100H0Z', CLAY],
			['M40 58L43 70M56 58L53 70', TERRA, 1.8], ['M48 10C30 10 21 23 22 35C23 48 36 54 41 61H55C60 54 73 48 74 35C75 23 66 10 48 10Z', BRICK],
			['M48 10C40 16 38 26 38.5 36C39 48 44 54 45 61H51C52 54 57 48 57.5 36C58 26 56 16 48 10Z', GOLD], [box(41, 69, 14, 11, 2), TERRA]
		]
	},
	hairstyles: {
		ground: MIST,
		shapes: [
			[disc(50, 18, 10), PLUM], ['M50 24C30 24 24 40 26 58C27 70 22 76 20 82C32 88 68 88 80 82C78 76 73 70 74 58C76 40 70 24 50 24Z', PLUM],
			['M43 66H57V80C57 88 70 88 78 94V100H22V94C30 88 43 88 43 80Z', '#d9a585'], [disc(50, 53, 16, 20), '#e6b697'],
			['M34 52C34 42 44 40 54 34C58 42 66 44 66 52C70 36 62 29 50 29S30 36 34 52Z', PLUM],
			['M43 54Q45.5 56 48 54M52 54Q54.5 56 57 54', PLUM, 1.6], ['M46 64Q50 67 54 64', BRICK, 2]
		]
	},
	baking: {
		ground: BLUSH,
		shapes: [
			['M29 58H71L65 87H35Z', WINE], ['M39 60L42 86M50 60V86M61 60L58 86', BRICK, 2.4],
			['M24 58C18 48 28 42 32 42C31 32 40 28 44 29C46 22 58 22 58 30C66 29 70 36 68 42C76 43 82 52 76 58Z', CREAM],
			['M34 47Q50 53 66 45', BLUSH, 3], [disc(51, 19, 6), BRICK], ['M52 14Q55 9 60 10', MOSS, 2]
		]
	},
	drawing: {
		ground: OAT,
		shapes: [
			['M16 78C26 60 34 92 44 76S58 80 66 84', STEEL, 3], ['M37 71L42 53L74 15L87 26L55 64Z', GOLD], ['M42 53L74 15L78.5 18.800L47 57Z', '#dccb7d'],
			['M37 71L42 53L55 64Z', '#e6c7a4'], ['M37 71L38.8 64.500L43.6 68.500Z', NIGHT], ['M74 15L79 9.500Q82 7 85 9.500L91 14.500Q93.5 17 91.5 20L87 26Z', BRICK]
		]
	},
	tattoos: {
		ground: MINT,
		shapes: [
			['M50 82C34 68 20 56 20 40C20 26 32 20 41 24C46 26 49 30 50 34C51 30 54 26 59 24C68 20 80 26 80 40C80 56 66 68 50 82Z', BRICK],
			['M8 45L20 47V65L10 62L14 54ZM92 45L80 47V65L90 62L86 54Z', TEAL], ['M14 44C34 56 66 56 86 44V58C66 70 34 70 14 58Z', CREAM],
			['M34 57H40M46 58.500H54M60 57H66', PINE, 2.6], ['M29 36C29 32 32 30 36 30', BLUSH, 3]
		]
	},
	nails: {
		ground: MIST,
		shapes: [
			[box(38, 12, 24, 36, 5), PLUM], [box(41, 46, 18, 7), LILAC], ['M30 60Q30 52 38 52H62Q70 52 70 60V80Q70 88 62 88H38Q30 88 30 80Z', BRICK],
			['M37 62V78', BLUSH, 4], ['M44 18V40', LILAC, 3]
		]
	},
	knitting: {
		ground: SAND,
		shapes: [
			['M20 16L66 74M82 14L34 74', TERRA, 3.4], [disc(18.5, 14, 4) + disc(83.5, 12, 4), GOLD], [disc(50, 58, 28), BRICK],
			['M26 46C40 44 58 56 64 82M34 36C50 38 68 52 74 72M24 60C34 58 46 68 50 86', BLUSH, 2.6], ['M58 32C48 42 34 60 32 78M72 42C62 46 50 60 46 85', WINE, 2.2],
			['M62 83C76 92 82 78 94 86', BRICK, 3]
		]
	},
	'small kitchens': {
		ground: HAY,
		shapes: [
			[box(0, 78, 100, 24), OLIVE], [box(12, 12, 76, 5), OLIVE], ['M24 17V24M40 17V22', OLIVE, 2], [disc(24, 30, 7), CLAY], ['M36 22H44V34H36Z', TEAL],
			['M50 45V39', NIGHT, 3], [disc(50, 38, 3.4), NIGHT], ['M76 56L88 50', STEEL, 6], ['M30 58C22 50 14 56 18 66C20 72 26 72 30 72', NIGHT, 3.6],
			['M26 54Q26 44 50 44T74 54V72Q74 78 68 78H32Q26 78 26 72Z', STEEL], [box(24, 52, 52, 4, 2), NIGHT]
		]
	},
	typography: {
		ground: OAT,
		shapes: [
			['M10 82L30 20H44L64 82H51L46.5 67H27L22.5 82ZM30.2 56H43.300L36.8 34Z', BRICK],
			['M80 45C68 43 64 51 64 53L73 55C74 52 80 52 80 57C70 57 62 60 62 71C62 84 76 86 81 78V82H90V58C90 49 86 46 80 45ZM80 64V68C80 76 71 76 71 70C71 65 75 64 80 64Z', NIGHT]
		]
	},
	watercolor: {
		ground: CREAM,
		shapes: [
			['M20 34C30 14 54 20 58 34S48 62 32 58S14 46 20 34Z', '#7fb0b9cc'], ['M46 44C54 30 80 32 84 48S74 78 58 74S38 58 46 44Z', '#d98d7fcc'], ['M22 64C30 52 50 56 52 68S42 88 30 86S16 74 22 64Z', '#d8bd55cc'],
			['M68 40L88 12', TERRA, 4], ['M71 36L66 43', STEEL, 6], ['M69 41C66 50 58 54 54 54C58 50 58 42 64 37Z', PLUM]
		]
	},
	ceramics: {
		ground: SKY,
		shapes: [
			[petal(50, 34, -15, -23, 4) + petal(50, 34, 14, -25, 4) + petal(50, 34, 0, -28, 4), SAGE],
			['M41 32H59L57 42C74 50 78 62 70 76C67 82 64 86 60 88H40C36 86 33 82 30 76C22 62 26 50 43 42Z', CREAM],
			['M27.5 57H72.500L74 65H26Z', NIGHT], ['M27 71L33 66L39 71L45 66L50 71L55 66L61 71L67 66L73 71', STEEL, 2.4]
		]
	},
	wallpapers: {
		ground: PINE,
		shapes: [
			...[[0, 100], [40, 100], [80, 100], [20, 78], [60, 78], [100, 78], [0, 56], [40, 56], [80, 56], [20, 34], [60, 34], [100, 34], [0, 12], [40, 12], [80, 12]]
				.toReversed()
				.flatMap(([x, y]): Shape[] => [[disc(x, y, 20), PINE], [disc(x, y, 17), TEAL], [disc(x, y, 11), MINT], [disc(x, y, 5.5), GOLD]])
		]
	},
	hiking: {
		ground: SKY,
		shapes: [
			[disc(24, 24, 8), CREAM], ['M8 80L46 22L84 80Z', STEEL], ['M46 22L58 40L51 38L46 44L40 38L34.5 39.500Z', CREAM], ['M48 80L74 42L104 84Z', NIGHT],
			['M0 76C30 66 70 84 100 74V100H0Z', MOSS], ['M22 88L36 64L50 88Z', GOLD], ['M36 64L41 88H31Z', OLIVE]
		]
	},
	'vintage cars': {
		ground: BLUSH,
		shapes: [
			[box(0, 74, 100, 28), BRICK], ['M8 72V60Q8 54 16 53L26 51L34 37Q36 34 40 34H60Q64 34 67 37L78 51Q92 53 92 62V72Z', TEAL],
			['M32 51L38.5 40H48V51ZM52 40H60L69 51H52Z', CREAM], ['M8 62H92', MINT, 2.4], [disc(28, 73, 10) + disc(72, 73, 10), WINE], [disc(28, 73, 4.5) + disc(72, 73, 4.5), CREAM], [disc(89, 60, 2.6), GOLD]
		]
	}
};
