import type { Page } from 'playwright-core';

/** Drawings in the style of the mock-ups, so that screenshots can be compared with them. */
function draw(n: number, w: number, h: number): string {
	const kinds = [
		['hills', '#d9d3b8', '#8d9a78', '#4e5b40'],
		['tulips', '#f0d9c4', '#7a4630', '#c98f6b'],
		['cup', '#efe6d8', '#b9a48a', '#6e5a45'],
		['towers', '#cfdde2', '#5f7f92', '#2f4856'],
		['tulips', '#f3ebc4', '#75631c', '#c7b04f'],
		['hills', '#d8cfe3', '#7d6a92', '#43365a'],
		['cup', '#d4e2dc', '#6f8f86', '#36504a'],
		['towers', '#eccfc9', '#a35f5a', '#5d2c2a']
	];
	const [kind, bg, a, b] = kinds[n % kinds.length];
	const hill = (y: number, fill: string) =>
		`<path d="M0 ${h * y} C${w * 0.3} ${h * (y - 0.12)} ${w * 0.6} ${h * (y + 0.12)} ${w} ${h * (y - 0.02)} V${h} H0Z" fill="${fill}"/>`;
	const parts: Record<string, () => string> = {
		hills: () => hill(0.46, a) + hill(0.6, b) + hill(0.74, '#0005') + `<circle cx="${w * 0.7}" cy="${h * 0.22}" r="${w * 0.1}" fill="#fff9"/>`,
		tulips: () =>
			`<rect x="${w * 0.22}" y="${h * 0.5}" width="${w * 0.56}" height="${h * 0.5}" rx="${w * 0.08}" fill="${a}"/>` +
			[-34, -17, 0, 17, 34].map((r) => `<ellipse cx="${w * (0.5 + r / 106)}" cy="${h * (0.3 + Math.abs(r) / 400)}" rx="${w * 0.075}" ry="${h * 0.2}" fill="${b}" transform="rotate(${r} ${w / 2} ${h / 2})"/>`).join(''),
		cup: () =>
			`<circle cx="${w / 2}" cy="${h * 0.52}" r="${w * 0.36}" fill="#fff8"/><circle cx="${w / 2}" cy="${h * 0.52}" r="${w * 0.26}" fill="${a}"/>` +
			`<path d="M${w * 0.3} ${h * 0.52}q${w * 0.2} ${-w * 0.2} ${w * 0.4} 0" stroke="${b}" stroke-width="${w * 0.055}" fill="none"/>`,
		towers: () => [[0.1, 0.44, a], [0.38, 0.43, b], [0.66, 0.17, a]].map(([x, y, f]) => `<rect x="${w * Number(x)}" y="${h * Number(y)}" width="${w * 0.24}" height="${h}" fill="${f}"/>`).join('')
	};
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${bg}"/>${parts[kind]()}</svg>`;
}

const RATIOS = [1.5, 1.25, 1, 1.78, 1.4, 1.2, 0.75, 1.5, 1.33, 2.6, 1.1, 0.5];

export async function drawnPictures(page: Page): Promise<void> {
	await page.route(/\/_pf\/i\.pinimg\.com\/\d+x\/.*sample\d+\.jpg/, (route) => {
		const [, w, n] = (/\/(\d+)x\/.*sample(\d+)\.jpg/.exec(route.request().url()) ?? []).map(Number);
		const ratio = RATIOS[(n * 5 + Math.floor(n / 12)) % RATIOS.length];
		return route.fulfill({ contentType: 'image/svg+xml', body: draw(n, w, Math.round(w * ratio)) });
	});
}
