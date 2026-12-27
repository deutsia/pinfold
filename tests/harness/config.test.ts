import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import capacitor from '../../capacitor.config.ts';
import kit from '../../svelte.config.js';

const root = join(import.meta.dirname, '../..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const RES = 'android/app/src/main/res';
const CAPACITOR = 'node_modules/@capacitor/android/capacitor/src/main/java/com/getcapacitor';

test('the origin of the old data is unchanged', () => {
	expect(capacitor.appId).toBe('com.deutsia.pinfold');
	expect(capacitor.server).toEqual({ androidScheme: 'https' });
});

test('Capacitor gets no cookies, no http plugin, no logs and no debugging', () => {
	expect(capacitor.plugins?.CapacitorCookies).toEqual({ enabled: false, disabled: true });
	expect(capacitor.plugins?.CapacitorHttp).toEqual({ enabled: false, disabled: true });
	expect(capacitor.loggingBehavior).toBe('none');
	expect(capacitor.android).toEqual({
		loggingBehavior: 'none',
		webContentsDebuggingEnabled: false,
		minWebViewVersion: 111
	});
});

test('the installed Capacitor honours those switches', () => {
	const bridge = read(`${CAPACITOR}/Bridge.java`);
	expect(bridge).toMatch(/DISABLEABLE_PLUGINS = Arrays\.asList\("CapacitorCookies", "CapacitorHttp"/);
	expect(bridge.match(/if \(isDisabled\(pluginId\)\) \{[^}]*return;/g)).toHaveLength(2);
	expect(read(`${CAPACITOR}/PluginConfig.java`)).toContain(
		'return getBoolean("enabled", false) && !getBoolean("disabled", false);'
	);
});

test('/_capacitor_http_interceptor_ serves nothing', () => {
	const server = read(`${CAPACITOR}/WebViewLocalServer.java`);
	const branch = server.slice(server.indexOf('startsWith(Bridge.CAPACITOR_HTTP_INTERCEPTOR_START)) {'));
	expect(branch).toMatch(/^[^}]*if \(!httpConfig\.isPatchEnabled\(\)\) \{\s*return null;\s*\}/);
	expect(branch.indexOf('isPatchEnabled')).toBeLessThan(branch.indexOf('handleCapacitorHttpRequest('));
	expect(read('android/app/src/main/java/com/deutsia/pinfold/MainActivity.java')).toContain(
		'bridge.setWebViewClient(new MediaInterceptor(bridge));'
	);
});

test('only the expected Capacitor plugins are built in', () => {
	const plugins = [...read('android/capacitor.settings.gradle').matchAll(/include ':([^']+)'/g)].map((m) => m[1]);
	expect(plugins).toEqual(['capacitor-android', 'capacitor-app', 'capacitor-haptics', 'capacitor-splash-screen']);
});

test('content security policy', () => {
	expect(kit.kit?.csp).toEqual({
		mode: 'hash',
		directives: {
			'default-src': ['none'],
			'script-src': ['self'],
			'style-src': ['self', 'unsafe-inline'],
			'img-src': ['self', 'data:', 'blob:'],
			'font-src': ['self'],
			'connect-src': ['self'],
			'base-uri': ['none'],
			'form-action': ['none'],
			'frame-src': ['none'],
			'object-src': ['none'],
			'worker-src': ['none']
		}
	});
});

test('cleartext is off except for onion and i2p; shared files come from two folders', () => {
	const net = read(`${RES}/xml/network_security_config.xml`);
	expect(net).toContain('<base-config cleartextTrafficPermitted="false" />');
	expect([...net.matchAll(/<domain [^>]*>([^<]+)</g)].map((m) => m[1])).toEqual(['onion', 'i2p']);
	const paths = read(`${RES}/xml/file_paths.xml`);
	expect([...paths.matchAll(/<([a-z-]+-path|root-path) [^>]*path="([^"]*)"/g)].map((m) => `${m[1]} ${m[2]}`)).toEqual([
		'cache-path clipboard/',
		'cache-path share/'
	]);
});

test('MainActivity alone is exported', () => {
	const manifest = read('android/app/src/main/AndroidManifest.xml');
	const exported = [...manifest.matchAll(/<(?:activity|provider|service|receiver)\b[^>]*>/g)]
		.filter((m) => m[0].includes('android:exported="true"'))
		.map((m) => /android:name="([^"]+)"/.exec(m[0])?.[1]);
	expect(exported).toEqual(['.MainActivity']);
	expect(manifest).toMatch(/android\.intent\.action\.SEND"[\s\S]*android:mimeType="text\/plain"/);
});

test('versions are exact and npm is the only package manager', () => {
	const pkg = JSON.parse(read('package.json'));
	for (const [name, version] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
		expect(`${name} ${version}`).toMatch(/ \d+\.\d+\.\d+$/);
	}
	expect(existsSync(join(root, 'pnpm-lock.yaml'))).toBe(false);
	expect(existsSync(join(root, 'yarn.lock'))).toBe(false);
});

test('a shipped build holds no fakes and no fixtures', ({ skip }) => {
	const dir = join(root, 'build/_app');
	if (!existsSync(dir)) return skip('no build/ yet');
	const code = readdirSync(dir, { recursive: true, encoding: 'utf8' })
		.filter((f) => f.endsWith('.js'))
		.map((f) => readFileSync(join(dir, f), 'utf8'))
		.join('\n');
	// Words that only the fakes, the fixtures and the kit page have. Not "resource_response" or "img-container": the real parsers read those.
	const found = ['__pinfold', '__kit', 'BOOKMARK_PLACEHOLDER', 'example_user'].filter((w) => code.includes(w));
	expect(found).toEqual([]);
});

test('nothing is copied to a cloud or a new phone, from any folder', () => {
	const rules = read(`${RES}/xml/data_extraction_rules.xml`);
	const folders = ['root', 'file', 'database', 'sharedpref', 'external'].flatMap((d) => (d === 'external' ? [d] : [d, `device_${d}`]));
	for (const part of ['cloud-backup', 'device-transfer']) {
		const inside = new RegExp(`<${part}>([\\s\\S]*?)</${part}>`).exec(rules)![1];
		expect([...inside.matchAll(/<exclude domain="(\w+)" path="\." \/>/g)].map((m) => m[1]).toSorted()).toEqual(folders.toSorted());
	}
});
