// Fails when code opens a network path or storage outside the places the plan allows, or has texts that cannot be
// translated. Run by `npm test`.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkTexts } from './texts.mjs';

const NATIVE_NET = 'android/app/src/main/java/com/deutsia/pinfold/net/';

/** @type {{ name: string, applies: (path: string) => boolean, pattern: RegExp }[]} */
const RULES = [
	{
		name: 'network client outside net/',
		applies: (p) => /^android\/app\/src\/main\/.*\.(java|kt)$/.test(p) && !p.startsWith(NATIVE_NET),
		pattern: /\bOkHttpClient\b|\bHttps?URLConnection\b|\bopenConnection\b|Socket\(|\b(?:DefaultHttp|Cronet|HttpEngine)DataSource\b/
	},
	{
		name: 'forbidden browser API',
		applies: (p) => p.startsWith('src/'),
		pattern:
			/\bCapacitorHttp\b|\bfetch\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b|\{@html\b|target=["'{]*_blank|\bconsole\.log\b|\bnavigator\.clipboard\b/
	},
	{
		name: 'localStorage outside data/migrate.ts',
		applies: (p) => p.startsWith('src/') && p !== 'src/lib/data/migrate.ts',
		pattern: /\blocalStorage\b/
	},
	{
		name: 'registerPlugin outside native/',
		applies: (p) => p.startsWith('src/') && !p.startsWith('src/lib/native/'),
		pattern: /\bregisterPlugin\b/
	},
	{
		// capacitor.config.ts allows WebView 111 and later. The browser of the tests is far newer and hides these.
		name: 'missing from the oldest WebView allowed',
		applies: (p) => p.startsWith('src/'),
		pattern:
			/\bURL\.(?:canParse|parse)\(|\b(?:Object|Map)\.groupBy\b|\bPromise\.(?:withResolvers|try)\b|\bArray\.fromAsync\b|\.(?:union|intersection|difference|symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\(|\.(?:values|keys|entries)\(\)\s*\.(?:map|filter|some|every|find|take|drop|reduce|flatMap|forEach|toArray)\(|\blight-dark\(|@starting-style\b/
	},
	{
		name: 'remote address in markup',
		applies: (p) => /^src\/.*\.(svelte|html)$/.test(p),
		pattern: /\b(?:src|srcset|href|style|poster|action)\s*=\s*(?:"[^"]*?|'[^']*?|\{[^}]*?|)(?:https?:\/\/|(?<=["'`(=])\/\/)/i
	},
	{
		name: 'remote address in a stylesheet',
		applies: (p) => /^src\/.*\.(css|svelte)$/.test(p),
		pattern: /(?:url\(\s*|@import\s+)["']?(?:https?:)?\/\//i
	}
];

/**
 * @param {string} path repository path with forward slashes
 * @param {string} text
 * @returns {string[]}
 */
export function check(path, text) {
	const found = [];
	for (const rule of RULES) {
		if (!rule.applies(path)) continue;
		for (const m of text.matchAll(new RegExp(rule.pattern, rule.pattern.flags + 'g'))) {
			const line = text.slice(0, m.index).split('\n').length;
			found.push(`${path}:${line}: ${rule.name}: ${m[0].trim().slice(0, 80)}`);
		}
	}
	return found;
}

/** @param {string} root */
export function checkTree(root) {
	return ['src', 'android/app/src/main'].flatMap((dir) =>
		readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
			.filter((f) => f.isFile() && /\.(ts|js|mjs|svelte|html|css|java|kt)$/.test(f.name))
			.map((f) => join(f.parentPath, f.name))
			.filter((f) => !f.includes(`${sep}assets${sep}`))
			.flatMap((f) => check(relative(root, f).split(sep).join('/'), readFileSync(f, 'utf8')))
	);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const root = join(import.meta.dirname, '..');
	const found = [...checkTree(root), ...checkTexts(root)];
	if (found.length > 0) {
		console.error(found.join('\n'));
		process.exit(1);
	}
	console.log('guard: ok');
}
