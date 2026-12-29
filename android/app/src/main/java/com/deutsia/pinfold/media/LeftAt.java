package com.deutsia.pinfold.media;

/** Where the last video stood when the user left Pinfold while it was open. In memory only, main thread only. */
final class LeftAt {
    private static String url;
    private static long positionMs;

    private LeftAt() {}

    static void keep(String video, long at) {
        url = video;
        positionMs = at;
    }

    /** Works once, and only for the same video: any video that opens forgets it. */
    static long take(String video, long otherwise) {
        long at = video.equals(url) ? positionMs : otherwise;
        keep(null, 0);
        return at;
    }
}
