package com.deutsia.pinfold.net;

import java.io.File;

/** A checked download. The caller deletes the file. */
public final class Fetched {
    public final byte[] head;
    public final File file;
    public final String mime;
    public final String ext;

    public Fetched(byte[] head, File file, String mime, String ext) {
        this.head = head;
        this.file = file;
        this.mime = mime;
        this.ext = ext;
    }
}
