// The texts of the app: `npm run texts` writes src/lib/i18n/keys.ts from src/languages/en.json.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hardCoded } from './hard-coded.mjs';

/** @typedef {string | Record<string, string>} Text */
/** @typedef {Record<string, Text>} Catalog */

export const FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'];
const KEYS = 'src/lib/i18n/keys.ts';
const LANGUAGES = 'src/languages';

/** @param {Text | undefined} text @returns {[string, string][]} */
const forms = (text) =>
	typeof text === 'string' ? [['other', text]] : Object.entries(text ?? {}).filter(([form]) => form !== 'description');
/** @param {string} text */
const places = (text) => new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
/** @param {Text} text */
const allPlaces = (text) => new Set(forms(text).flatMap(([, words]) => [...places(words)]));
/** @param {Text} text */
const isPlural = (text) => forms(text).length > 1;

/** @param {Catalog} english */
export function keysFile(english) {
	const lines = Object.entries(english).map(([key, text]) => {
		const names = allPlaces(text);
		// The count is always needed to choose the form, also where the text leaves the number out.
		if (isPlural(text)) names.add('count');
		return `\t'${key}': ${[...names].sort().map((n) => `'${n}'`).join(' | ') || 'never'};`;
	});
	return `// Made by \`npm run texts\` from src/languages/en.json. Do not edit.

/** Every text of the app, with the names of the values it needs. */
export interface Places {
${lines.join('\n')}
}
export type Key = keyof Places;
`;
}

/**
 * What the build needs of a file: no notes for translators, and a plain string where there is only one form.
 * @param {Catalog} catalog
 */
export function withoutNotes(catalog) {
	return Object.fromEntries(
		Object.entries(catalog).map(([key, text]) => {
			const all = forms(text);
			return [key, all.length === 1 && all[0][0] === 'other' ? all[0][1] : Object.fromEntries(all)];
		})
	);
}

/**
 * @param {string} code
 * @param {Catalog} catalog
 * @param {Catalog} english
 * @returns {string[]}
 */
export function checkCatalog(code, catalog, english) {
	const found = [];
	const needed = new Intl.PluralRules(code).resolvedOptions().pluralCategories;
	for (const [key, text] of Object.entries(catalog)) {
		const source = english[key];
		if (source === undefined) {
			found.push(`${code}.json: ${key}: not in en.json`);
			continue;
		}
		const all = forms(text);
		if (all.every(([, words]) => words === '')) {
			// Weblate leaves this for a text without a translation. English is shown.
			if (code === 'en') found.push(`${code}.json: ${key}: empty`);
			continue;
		}
		for (const [form, words] of all) {
			if (!FORMS.includes(form)) found.push(`${code}.json: ${key}: unknown form "${form}"`);
			if (typeof words !== 'string') found.push(`${code}.json: ${key}: "${form}" is not a text`);
			else {
				const known = allPlaces(source).add(isPlural(source) ? 'count' : '');
				for (const name of places(words)) if (!known.has(name)) found.push(`${code}.json: ${key}: unknown place {${name}}`);
			}
		}
		const other = all.find(([form]) => form === 'other')?.[1];
		if (!other) found.push(`${code}.json: ${key}: the form "other" is missing`);
		else for (const name of allPlaces(source)) {
			if (!places(other).has(name)) found.push(`${code}.json: ${key}: {${name}} is missing`);
		}
		if (isPlural(source)) {
			const given = all.filter(([, words]) => words !== '').map(([form]) => form);
			for (const form of needed) if (form !== 'other' && !given.includes(form)) found.push(`${code}.json: ${key}: the form "${form}" is missing`);
		}
	}
	return found;
}

/** @param {string} file @returns {Catalog} */
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));

/**
 * The files agree with each other, and Android knows the same languages as the page.
 * @param {string} root
 * @returns {string[]}
 */
export function checkLanguages(root) {
	const res = join(root, 'android/app/src/main/res');
	const english = read(join(root, LANGUAGES, 'en.json'));
	const found = [];
	if (readFileSync(join(root, KEYS), 'utf8') !== keysFile(english)) found.push(`${KEYS}: not up to date. Run: npm run texts`);
	const listed = [...readFileSync(join(res, 'xml/locales_config.xml'), 'utf8').matchAll(/android:name="([^"]+)"/g)].map((m) => m[1]);
	const codes = readdirSync(join(root, LANGUAGES)).map((f) => f.replace(/\.json$/, ''));
	for (const code of codes) {
		found.push(...checkCatalog(code, read(join(root, LANGUAGES, `${code}.json`)), english));
		if (!listed.includes(code)) found.push(`locales_config.xml: ${code} is missing`);
		// Android knows Indonesian by its old code.
		const folder = code === 'en' ? 'values' : code === 'id' ? 'values-in' : `values-b+${code.replaceAll('-', '+')}`;
		const strings = join(res, folder, 'strings.xml');
		const name = existsSync(strings) ? readFileSync(strings, 'utf8').match(/<string name="language"[^>]*>([^<]*)</)?.[1] : null;
		if (name !== code) found.push(`res/${folder}/strings.xml: the text named language must be ${code}`);
	}
	for (const code of listed) if (!codes.includes(code)) found.push(`${LANGUAGES}/${code}.json: missing, but in locales_config.xml`);
	return found;
}

/**
 * The code uses every text there is and no other, and has no words of its own.
 * @param {{ path: string, text: string }[]} files
 * @param {string[]} keys
 * @returns {string[]}
 */
export function checkUse(files, keys) {
	const found = [];
	const known = new Set(keys);
	const groups = new Set(keys.map((k) => k.split('.')[0]));
	const used = new Set();
	/** @type {string[]} */
	const starts = [];
	for (const { path, text } of files) {
		for (const m of text.matchAll(/(['"`])([a-z]+)\.([a-z]\w*)\1/gi)) {
			const key = `${m[2]}.${m[3]}`;
			if (known.has(key)) used.add(key);
			else if (groups.has(m[2]) && key !== 'pin.it') found.push(`${path}:${text.slice(0, m.index).split('\n').length}: not in en.json: ${key}`);
		}
		for (const m of text.matchAll(/`([a-z]+\.\w*)\$\{/gi)) starts.push(m[1]);
		for (const { line, text: words } of hardCoded(path, text)) found.push(`${path}:${line}: words outside en.json: ${words.slice(0, 80)}`);
	}
	for (const key of keys) if (!used.has(key) && !starts.some((s) => key.startsWith(s))) found.push(`en.json: ${key}: not used`);
	return found;
}

/** @param {string} root */
export function checkTexts(root) {
	const src = join(root, 'src');
	const files = readdirSync(src, { recursive: true, encoding: 'utf8' })
		.map((f) => f.split(sep).join('/'))
		.filter((f) => /\.(ts|svelte)$/.test(f) && !/\.d\.ts$|^lib\/native\/fake\/|^lib\/i18n\/(?!index)/.test(f))
		.map((f) => ({ path: `src/${f}`, text: readFileSync(join(src, f), 'utf8') }));
	return [...checkLanguages(root), ...checkUse(files, Object.keys(read(join(root, LANGUAGES, 'en.json'))))];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const root = join(import.meta.dirname, '..');
	writeFileSync(join(root, KEYS), keysFile(read(join(root, LANGUAGES, 'en.json'))));
}
