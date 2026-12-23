package com.deutsia.pinfold.net;

import android.content.Context;

import java.io.IOException;

import okhttp3.Call;

/** Stand-in from W0: always blocked, opens no connection. N1 replaces it. */
public final class Router {
    private static final Router INSTANCE = new Router();

    private Router() {}

    public static Router get(Context c) {
        return INSTANCE;
    }

    /** Streams to a temporary file in cacheDir/tmp after status, type, size and magic-byte checks. */
    public Fetched fetchToFile(String canonicalUrl, long maxBytes) throws IOException {
        throw new RouteException("BLOCKED");
    }

    /** Client for Media3. Enforces the same policy in an interceptor. Throws RouteException if video is not allowed now. */
    public Call.Factory mediaCalls() throws RouteException {
        throw new RouteException("BLOCKED");
    }

    public String routeStateJson() {
        return "{\"config\":null,\"blocked\":\"unset\",\"epoch\":0,"
            + "\"caps\":{\"search\":false,\"browse\":false,\"images\":false,\"video\":false}}";
    }
}
