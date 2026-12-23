import { join } from 'node:path';
import { expect, test } from 'vitest';
import { check, checkTree } from '../../scripts/guard.mjs';

const JAVA = 'android/app/src/main/java/com/deutsia/pinfold/';

test.each([
	[`${JAVA}device/A.java`, 'new OkHttpClient()'],
	[`${JAVA}device/A.java`, 'url.openConnection()'],
	[`${JAVA}media/A.java`, 'new Socket(host, 80)'],
	[`${JAVA}media/A.java`, 'new DefaultHttpDataSource.Factory()'],
	['src/lib/api/index.ts', 'await fetch(url)'],
	['src/lib/api/index.ts', "import { CapacitorHttp } from '@capacitor/core'"],
	['src/lib/data/library.svelte.ts', "localStorage.getItem('x')"],
	['src/lib/data/library.svelte.ts', 'console.log(x)'],
	['src/lib/app/x.ts', 'navigator.clipboard.writeText(link)'],
	['src/lib/app/x.ts', "registerPlugin('Router')"],
	['src/routes/+page.svelte', '{@html pin.title}'],
	['src/routes/+page.svelte', '<a href={x} target="_blank">'],
	['src/routes/+page.svelte', '<img src="https://i.pinimg.com/a.jpg">'],
	['src/routes/+page.svelte', '<img src="//i.pinimg.com/a.jpg">'],
	['src/routes/+page.svelte', '<a href={`https://${host}/`}>'],
	['src/routes/+page.svelte', '<div style="background: url(http://x.example/a)">'],
	['src/lib/x.ts', 'URL.canParse(text)'],
	['src/lib/x.ts', 'Object.groupBy(list, by)'],
	['src/lib/x.ts', 'map.values().map(f)'],
	['src/app.css', "@import 'https://fonts.example/a.css';"]
])('%s refuses %s', (path, text) => {
	expect(check(path, text)).not.toEqual([]);
});

test.each([
	[`${JAVA}net/Router.java`, 'new OkHttpClient(); new Socket(a, b)'],
	['src/lib/data/migrate.ts', "localStorage.getItem('pinfold-favorites')"],
	['src/lib/native/index.ts', "registerPlugin('Router')"],
	['src/lib/ui/x.ts', 'Router.prefetch({ urls })'],
	['src/lib/api/index.ts', "const base = 'https://www.pinterest.com/resource/'"],
	['src/routes/+page.svelte', '<img src={mediaUrl(url)} alt=""> <a href="/search">Search</a>']
])('%s allows %s', (path, text) => {
	expect(check(path, text)).toEqual([]);
});

test('the repository passes', () => {
	expect(checkTree(join(import.meta.dirname, '../..'))).toEqual([]);
});
