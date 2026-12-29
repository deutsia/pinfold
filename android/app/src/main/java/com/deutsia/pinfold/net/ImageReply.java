package com.deutsia.pinfold.net;

import java.io.Closeable;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;

/** A picture for the page. status is the server's; mime is set and the body filled only when it is 200. */
final class ImageReply implements Closeable {
    final int status;
    final String mime;
    final InputStream body;
    /** It is on its way from a server, not a copy on this phone. */
    final boolean sent;

    ImageReply(int status, String mime, InputStream body) {
        this(status, mime, body, false);
    }

    ImageReply(int status, String mime, InputStream body, boolean sent) {
        this.status = status;
        this.mime = mime;
        this.body = body;
        this.sent = sent;
    }

    /** Runs `then` once, when the picture was read to its end. */
    ImageReply whenRead(Runnable then) {
        return new ImageReply(status, mime, new FilterInputStream(body) {
            private boolean told;

            private int seen(int n) {
                if (n == -1 && !told) {
                    told = true;
                    then.run();
                }
                return n;
            }

            @Override
            public int read() throws IOException {
                return seen(super.read());
            }

            @Override
            public int read(byte[] b, int off, int len) throws IOException {
                return seen(super.read(b, off, len));
            }
        }, sent);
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
