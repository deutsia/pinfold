// Finds words for the user that are written in the code instead of src/languages/en.json.
import { parse } from 'svelte/compiler';

/** Names, and what is read by developers or by other programs. */
const NAMES = new Set([
	'Pinfold', 'Monero', 'Android System WebView', 'Svelte, Capacitor and Tailwind CSS', 'OkHttp, Okio, Kotlin, AndroidX and Media3',
	'Bricolage Grotesque', 'MIT License', 'Apache License, version 2.0', 'SIL Open Font License, version 1.1',
	'GNU General Public License, version 3',
	// Native plugins, and a media query
	'Router', 'Store', 'Device', 'Player', '(prefers-reduced-motion: reduce)'
]);
/** Files whose words are not for the user, or are the same in every language. */
const EXCEPTIONS = [
	// Technical details that are copied for whoever looks into a problem, always in English.
	{ file: /lib\/app\/details\.ts$/, text: /^unknown version$|^Pinfold …|^Android API/ },
	{ file: /lib\/ui\/State\.svelte$/, text: /^unknown version$|^Pinfold …|^Android API/ },
	{ file: /routes\/\+error\.svelte$/, text: /^screen status/ },
	{ file: /lib\/app\/StorageTrouble\.svelte$/, text: /^storage can't be read$/ },
	// The English name is what a topic is stored by.
	{ file: /lib\/data\/topics\.ts$/, text: /^[a-z ]+$/ },
	{ file: /licenses\/\+page\.svelte$/, text: /Copyright/ },
	// The addresses of the sources
	{ file: /about\/\+page\.svelte$/, text: /^github\.com\// },
	{ file: /lib\/app\/moves\.svelte\.ts$/, text: /^main input$/ }
];
/** Attributes that are read out or shown. In a component any text is suspicious, so these are for plain elements. */
const SHOWN = /^(?:aria-(?:label|description|roledescription|valuetext|placeholder)|title|placeholder|alt|label|content)$/;
/** What a component takes that is not for the user. */
const TECHNICAL = /^(?:name|icon|kind|type|href|class|style|role|use|key|id|loading|describedby|data-.*|aria-(?!label).*|autocomplete|autocapitalize|inputmode|enterkeyhint|dir|lang|color|size|slot|value)$/;

const hasWords = (/** @type {string} */ text) => /\p{L}{2,}/u.test(text);
/** A sentence, or one word that begins like one. Keys, codes, classes and addresses are not. */
const looksSaid = (/** @type {string} */ text) => {
	const s = text.trim();
	if (NAMES.has(s) || !hasWords(s)) return false;
	if (/^\p{Lu}[\p{Ll}’']+[.!?:…]?$/u.test(s)) return true;
	// A place for a value is a … here.
	if (/^\p{Lu}\p{Ll}+ …|^… \p{L}{3,}[.!?]?$/u.test(s)) return true;
	return /\p{L}{2,}[,.:;!?’”]? +[\p{L}“]/u.test(s) && !/[{}<>=;|]|https?:|--|^\w+ [\w-]+\/|\bpx\b/.test(s);
};

/**
 * @param {string} path
 * @param {string} source
 * @returns {{ line: number, text: string }[]}
 */
export function hardCoded(path, source) {
	const isSvelte = path.endsWith('.svelte');
	const head = '<script lang="ts">';
	const root = parse(isSvelte ? source : `${head}${source}\n</script>`, { modern: true });
	const shift = isSvelte ? 0 : head.length;
	/** @type {{ line: number, text: string }[]} */
	const found = [];
	/** @param {any} node @param {string} words */
	function add(node, words) {
		const text = words.trim().replace(/\s+/g, ' ');
		if (EXCEPTIONS.some((e) => e.file.test(path) && e.text.test(text))) return;
		found.push({ line: source.slice(0, Math.max(0, node.start - shift)).split('\n').length, text });
	}

	/** @param {any} node @param {any} parent */
	function visit(node, parent) {
		if (!node || typeof node !== 'object') return;
		if (Array.isArray(node)) {
			for (const n of node) visit(n, parent);
			return;
		}
		switch (node.type) {
			case 'StyleSheet':
			case 'Comment':
			case 'ImportDeclaration':
			case 'ExportAllDeclaration':
			case 'TSLiteralType':
			case 'StyleDirective':
				return;
			case 'Text':
				if (parent?.type !== 'Attribute' && hasWords(node.data) && !NAMES.has(node.data.trim())) add(node, node.data);
				return;
			case 'Attribute': {
				if (node.name === 'class' || node.name === 'style') return;
				const isComponent = parent?.type === 'Component';
				const shown = isComponent ? !TECHNICAL.test(node.name) : SHOWN.test(node.name) && parent?.name !== 'meta';
				for (const part of Array.isArray(node.value) ? node.value : [node.value]) {
					if (part?.type !== 'Text') visit(part, node);
					else if (shown && hasWords(part.data) && !NAMES.has(part.data.trim())) add(part, part.data);
				}
				return;
			}
			case 'NewExpression':
				// What an error says is for developers. Those that are shown take their words from the catalog.
				if (/Error$/.test(node.callee?.name ?? '')) return;
				break;
			case 'BinaryExpression':
				// Something to compare with, such as the name of a key.
				if (/^[=!]==?$/.test(node.operator)) return;
				break;
			case 'Property':
				visit(node.value, node);
				return;
			case 'Literal':
				if (typeof node.value === 'string' && looksSaid(node.value) && !(parent?.type === 'MemberExpression')) add(node, node.value);
				return;
			case 'TemplateLiteral': {
				const text = node.quasis.map((/** @type {any} */ q) => q.value.cooked ?? '').join('\u2026');
				if (looksSaid(text)) add(node, text);
				visit(node.expressions, node);
				return;
			}
		}
		for (const [key, child] of Object.entries(node)) {
			if (key !== 'loc' && key !== 'parent' && key !== 'metadata' && child && typeof child === 'object') {
				visit(child, node);
			}
		}
	}
	visit([root.instance, root.module, root.fragment], null);
	return found;
}
