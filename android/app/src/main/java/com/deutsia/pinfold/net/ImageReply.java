package com.deutsia.pinfold.net;

import java.io.Closeable;
import java.io.IOException;
import java.io.InputStream;

/** A picture for the page. status is the server's; mime is set and the body filled only when it is 200. */
final class ImageReply implements Closeable {
    final int status;
    final String mime;
    final InputStream body;

    ImageReply(int status, String mime, InputStream body) {
        this.status = status;
        this.mime = mime;
        this.body = body;
    }

    /** What the page sees when there was no answer from a server. */
    static int statusFor(String code) {
        switch (code) {
            case "BLOCKED":
            case "NOT_ALLOWED":
            case "NOT_ON_ROUTE":
                return 403;
            case "ROUTE_DOWN":
            case "OFFLINE":
            case "CANCELLED":
                return 503;
            case "TIMEOUT":
                return 504;
            default:
                return 502;
        }
    }

    @Override
    public void close() throws IOException {
        body.close();
    }
}
