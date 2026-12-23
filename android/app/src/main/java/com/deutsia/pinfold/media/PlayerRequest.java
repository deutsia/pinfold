package com.deutsia.pinfold.media;

import android.content.Intent;
import android.content.pm.ActivityInfo;

/** What the page asked to play. */
final class PlayerRequest {
    static final long LOOP_LIMIT_MS = 30_000;

    private static final String URL = "url";
    private static final String HLS = "hls";
    private static final String TITLE = "title";
    private static final String WIDTH = "w";
    private static final String HEIGHT = "h";
    private static final String LOOP = "loop";
    private static final String MUTED = "muted";

    final String url;
    final boolean hls;
    final String title;
    final int width;
    final int height;
    final boolean loop;
    final boolean muted;

    private PlayerRequest(String url, boolean hls, String title, int width, int height, boolean loop, boolean muted) {
        this.url = url;
        this.hls = hls;
        this.title = title;
        this.width = width;
        this.height = height;
        this.loop = loop;
        this.muted = muted;
    }

    /** Null when it cannot be played whatever the route is. Which hosts are allowed is the router's decision. */
    static PlayerRequest of(String url, String type, String title, int width, int height, boolean loop, boolean muted) {
        if (url == null || !url.startsWith("https://")) return null;
        boolean hls = "hls".equals(type);
        if (!hls && !"mp4".equals(type)) return null;
        boolean sized = width > 0 && height > 0;
        return new PlayerRequest(url, hls, title == null ? "" : title.trim(), sized ? width : 0, sized ? height : 0, loop, muted);
    }

    static PlayerRequest from(Intent i) {
        return of(i.getStringExtra(URL), i.getBooleanExtra(HLS, false) ? "hls" : "mp4", i.getStringExtra(TITLE),
            i.getIntExtra(WIDTH, 0), i.getIntExtra(HEIGHT, 0), i.getBooleanExtra(LOOP, false), i.getBooleanExtra(MUTED, false));
    }

    Intent into(Intent i) {
        return i.putExtra(URL, url).putExtra(HLS, hls).putExtra(TITLE, title).putExtra(WIDTH, width)
            .putExtra(HEIGHT, height).putExtra(LOOP, loop).putExtra(MUTED, muted);
    }

    /** Only once the real length is known: a wrong or missing length in the pin must not loop a long video. */
    boolean loops(long durationMs) {
        return loop && durationMs > 0 && durationMs < LOOP_LIMIT_MS;
    }

    /** Full screen follows the shape of the video. Square or unknown leaves the phone as it is held. */
    static int orientation(int width, int height) {
        if (width <= 0 || height <= 0 || width == height) return ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
        return width > height ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT;
    }
}
