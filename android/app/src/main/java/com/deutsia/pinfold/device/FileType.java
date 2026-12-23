package com.deutsia.pinfold.device;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;

/** What a file is according to its first bytes. */
enum FileType {
    JPEG("jpg", "image/jpeg", false),
    PNG("png", "image/png", false),
    GIF("gif", "image/gif", false),
    WEBP("webp", "image/webp", false),
    MP4("mp4", "video/mp4", true),
    WEBM("webm", "video/webm", true);

    final String ext;
    final String mime;
    final boolean video;

    FileType(String ext, String mime, boolean video) {
        this.ext = ext;
        this.mime = mime;
        this.video = video;
    }

    /** Null for anything else, also for HEIC and AVIF: their metadata cannot be taken out here. */
    static FileType of(ByteBuffer b) {
        if (starts(b, 0, "\u00FF\u00D8\u00FF")) return JPEG;
        if (starts(b, 0, "\u0089PNG\r\n\u001A\n")) return PNG;
        if (starts(b, 0, "GIF87a") || starts(b, 0, "GIF89a")) return GIF;
        if (starts(b, 0, "RIFF") && starts(b, 8, "WEBP")) return WEBP;
        if (starts(b, 0, "\u001A\u0045\u00DF\u00A3")) return WEBM;
        if (starts(b, 4, "ftyp")) {
            for (String brand : new String[] {"avif", "avis", "heic", "heix", "heim", "heis", "hevc", "mif1", "msf1"}) {
                if (starts(b, 8, brand)) return null;
            }
            return MP4;
        }
        return null;
    }

    static boolean starts(ByteBuffer b, int at, String bytes) {
        byte[] wanted = bytes.getBytes(StandardCharsets.ISO_8859_1);
        if (at < 0 || b.limit() - at < wanted.length) return false;
        for (int i = 0; i < wanted.length; i++) if (b.get(at + i) != wanted[i]) return false;
        return true;
    }
}
