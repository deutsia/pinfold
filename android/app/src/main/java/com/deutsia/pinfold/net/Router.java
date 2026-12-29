package com.deutsia.pinfold.net;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;

import java.io.IOException;

import okhttp3.Call;

/** The only way from this app to the network. The rules are in RouterCore and Transport; this class connects them to Android. */
public final class Router {
    private static volatile Router instance;
    private final RouterCore core;

    private Router(Context app) {
        ConnectivityManager connectivity = app.getSystemService(ConnectivityManager.class);
        Env env = new Env();
        env.online = () -> connectivity == null || connectivity.getActiveNetwork() != null;
        env.metered = () -> connectivity != null && connectivity.isActiveNetworkMetered();
        core = new RouterCore(env, new StoredPrefs(app.getSharedPreferences("pinfold_router", Context.MODE_PRIVATE)), app.getCacheDir(), app.getFilesDir());
    }

    public static Router get(Context c) {
        if (instance == null) {
            synchronized (Router.class) {
                if (instance == null) instance = new Router(c.getApplicationContext());
            }
        }
        return instance;
    }

    RouterCore core() {
        return core;
    }

    public interface Files {
        /** Streams to a temporary file in cacheDir/tmp after status, type, size and magic-byte checks. */
        Fetched fetch(String canonicalUrl, long maxBytes) throws IOException;
    }

    /** Get it when the user asks, not later: turning an instance on or off ends it, so nothing asked for before goes the other way. */
    public Files files() {
        return core.files();
    }

    /** Client for Media3. Enforces the same policy in an interceptor. Throws RouteException if video is not allowed now. */
    public Call.Factory mediaCalls() throws RouteException {
        return core.mediaCalls();
    }

    private static final class StoredPrefs implements RouterCore.Prefs {
        private final SharedPreferences prefs;

        StoredPrefs(SharedPreferences prefs) {
            this.prefs = prefs;
        }

        @Override
        public String get(String key) {
            return prefs.getString(key, null);
        }

        @Override
        public boolean put(String key, String value) {
            return prefs.edit().putString(key, value).commit();
        }
    }
}
