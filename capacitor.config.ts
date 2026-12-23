import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
	// appId, androidScheme and the default hostname make up the origin that holds the old data. Never change them.
	appId: 'com.deutsia.pinfold',
	appName: 'Pinfold',
	webDir: 'build',
	loggingBehavior: 'none',
	server: {
		androidScheme: 'https'
	},
	android: {
		loggingBehavior: 'none',
		webContentsDebuggingEnabled: false,
		minWebViewVersion: 111
	},
	plugins: {
		CapacitorCookies: { enabled: false, disabled: true },
		CapacitorHttp: { enabled: false, disabled: true },
		SplashScreen: { launchAutoHide: true, showSpinner: false },
		SystemBars: { initialViewportFitValueHint: 'cover' }
	}
};

export default config;
