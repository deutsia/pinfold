import type { RouterCode } from './router.ts';

export type Incoming = { kind: 'link'; value: string } | { kind: 'text'; value: string };
/** `language` is the one Android picked among those of the app. `locales` are the phone's, the one it prefers first. */
export interface PhoneLanguage {
	language: string;
	locales: string[];
}
/** What the file dialog was open for when Android ended the app behind it. */
export interface CutShort {
	what: 'import' | 'export';
}
export interface SavedMedia {
	name: string;
	bytes: number;
	usedIndex: number;
	/** Where it is on the phone, such as Pictures/Pinfold. */
	folder: string;
	/** For openMedia. Missing when Android 8 or 9 did not tell it in time. */
	uri?: string;
}
export interface DevicePlugin {
	/** Fetches through the router. First url that works wins. Asks for storage permission on API 26-28. */
	saveMedia(o: { urls: string[]; type: 'image' | 'video' }): Promise<SavedMedia>;
	/** Shows a file from saveMedia in the phone's app for it. GONE when it was deleted. */
	openMedia(o: { uri: string }): Promise<void>;
	/** The page's own clipboard is refused in many WebViews. */
	copyText(o: { text: string }): Promise<void>;
	copyImage(o: { urls: string[] }): Promise<void>;
	shareText(o: { text: string }): Promise<void>;
	/** `text` goes along, for apps that take both. */
	shareImage(o: { urls: string[]; text?: string }): Promise<void>;
	/** For these five use files.ts. Without `file` it starts a new one, which shareFile or exportFile uses up. */
	addPart(o: { file?: string; text: string }): Promise<{ file: string }>;
	shareFile(o: { name: string; mime: string; file: string }): Promise<void>;
	exportFile(o: { name: string; mime: string; file: string }): Promise<{ saved: boolean }>;   // system file picker
	importFile(o: { maxBytes: number }): Promise<{ file: string | null }>;                      // null = user cancelled
	/** One part after another, then an empty one. */
	readPart(o: { file: string }): Promise<{ text: string }>;
	openExternal(o: { url: string }): Promise<{ opened: boolean }>;                             // http/https only
	/** Android's page for the links that open in the app. */
	openLinkSettings(): Promise<void>;
	/** Behind the bars and before the page has drawn. A color is kept, null follows the phone. Black is for the viewer, until false. */
	setGround(o: { color: string | null } | { black: boolean }): Promise<void>;
	setWindowPrivacy(o: { hideInRecents: boolean; blockScreenshots: boolean }): Promise<{ hideNeedsScreenshotBlock: boolean }>;
	setAppLock(o: { enabled: boolean }): Promise<{ enabled: boolean }>;                         // asks for the screen lock first
	info(): Promise<{ version: string; sdk: number; webView: string; fontScale: number }>;
	language(): Promise<PhoneLanguage>;
	/** clearApplicationUserData(); the process ends. */
	eraseAll(): Promise<void>;
	addListener(e: 'incoming', cb: (i: Incoming) => void): Promise<{ remove(): Promise<void> }>; // kept until first listener
	addListener(e: 'cutShort', cb: (c: CutShort) => void): Promise<{ remove(): Promise<void> }>; // kept until first listener
	addListener(e: 'language', cb: (l: PhoneLanguage) => void): Promise<{ remove(): Promise<void> }>;
}

export type DeviceCode = 'PERMISSION_DENIED' | 'STORAGE_FULL' | 'NOT_SUPPORTED' | 'NO_APP' | 'GONE' | RouterCode;
