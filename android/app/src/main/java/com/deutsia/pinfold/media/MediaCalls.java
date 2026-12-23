package com.deutsia.pinfold.media;

import java.util.Locale;

import okhttp3.Call;
import okhttp3.Headers;
import okhttp3.Request;

/**
 * Sits between Media3 and the router's client. Media3 adds headers of its own, such as Icy-MetaData,
 * that name the player to the server. Only the two that playback needs go through.
 */
final class MediaCalls implements Call.Factory {
    private final Call.Factory router;

    MediaCalls(Call.Factory router) {
        this.router = router;
    }

    @Override
    public Call newCall(Request request) {
        Headers.Builder kept = new Headers.Builder();
        for (int i = 0; i < request.headers().size(); i++) {
            String name = request.headers().name(i);
            String lower = name.toLowerCase(Locale.ROOT);
            if (lower.equals("range") || lower.equals("accept-encoding")) kept.add(name, request.headers().value(i));
        }
        return router.newCall(request.newBuilder().headers(kept.build()).build());
    }
}
