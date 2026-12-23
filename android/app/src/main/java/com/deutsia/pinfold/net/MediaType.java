package com.deutsia.pinfold.net;

import java.nio.charset.StandardCharsets;

/** File type read from the first bytes. The type a server claims is never trusted alone. */
final class MediaType {
    static final int HEAD = 64;

    final String mime;
    final String ext;

    private MediaType(String mime, String ext) {
        this.mime = mime;
        this.ext = ext;
    }

    boolean isImage() {
        return mime.startsWith("image/");
    }

    /** True when the Content-Type header names the same family (picture or video) as the bytes. */
    boolean agreesWith(String contentType) {
        return contentType != null && contentType.trim().regionMatches(true, 0, mime, 0, mime.indexOf('/') + 1);
    }

    /** Null when the bytes are not a picture or video this app shows. */
    static MediaType of(byte[] head) {
        String s = new String(head, StandardCharsets.ISO_8859_1);
        if (s.startsWith("\u00FF\u00D8\u00FF")) return new MediaType("image/jpeg", "jpg");
        if (s.startsWith("\u0089PNG\r\n\u001A\n")) return new MediaType("image/png", "png");
        if (s.startsWith("GIF87a") || s.startsWith("GIF89a")) return new MediaType("image/gif", "gif");
        if (s.startsWith("RIFF") && s.startsWith("WEBP", 8)) return new MediaType("image/webp", "webp");
        if (s.startsWith("\u001A\u0045\u00DF\u00A3")) return new MediaType("video/webm", "webm");
        if (s.startsWith("ftyp", 4) && s.length() >= 12) {
            String brand = s.substring(8, 12);
            if (brand.equals("avif") || brand.equals("avis")) return new MediaType("image/avif", "avif");
            if (brand.equals("mif1") || brand.equals("msf1")) {
                return s.indexOf("avif", 16) >= 0 ? new MediaType("image/avif", "avif") : new MediaType("image/heif", "heif");
            }
            if (brand.startsWith("hei") || brand.startsWith("hev")) return new MediaType("image/heif", "heif");
            return new MediaType("video/mp4", "mp4");
        }
        return null;
    }
}
