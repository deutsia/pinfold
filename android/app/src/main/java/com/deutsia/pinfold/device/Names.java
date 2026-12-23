package com.deutsia.pinfold.device;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

/** File names that say nothing about the app or the source. */
final class Names {
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss", Locale.ROOT);
    private static String last = "";
    private static int repeat;

    private Names() {}

    /** picture-20261223-141502.jpg, then picture-20261223-141502-2.jpg within the same second. */
    static synchronized String forMedia(FileType type, LocalDateTime now) {
        String time = TIME.format(now);
        repeat = time.equals(last) ? repeat + 1 : 1;
        last = time;
        return (type.video ? "video-" : "picture-") + time + (repeat == 1 ? "" : "-" + repeat) + "." + type.ext;
    }

    /** Makes a name from the page safe as the name of one file. Keeps its end, so the extension survives. */
    static String clean(String name) {
        String s = name == null ? "" : name.replaceAll("[\\p{Cntrl}\\p{Cf}/\\\\:*?\"<>|]+", "_").replaceAll("^[.\\s]+", "").strip();
        // File systems count bytes: 60 characters stay below 255 bytes in every script.
        if (s.length() > 60) {
            int from = s.length() - 60;
            if (Character.isLowSurrogate(s.charAt(from))) from++;
            s = s.substring(from).replaceAll("^[.\\s]+", "");
        }
        return s.isEmpty() ? "file" : s;
    }
}
