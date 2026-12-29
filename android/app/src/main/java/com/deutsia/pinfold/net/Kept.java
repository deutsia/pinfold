package com.deutsia.pinfold.net;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Collection;
import java.util.HashSet;
import java.util.Set;
import java.util.function.ToLongFunction;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import okhttp3.HttpUrl;
import okio.ByteString;

/** One copy of each saved picture, so that the library also has its pictures without a connection. */
final class Kept {
    /** Pinterest has the same picture in several sizes: /236x/ab/c.jpg, /736x/ab/c.jpg, /originals/ab/c.png. */
    private static final Pattern SIZED = Pattern.compile("/(\\d+x|originals)/(.+?)(?:\\.[A-Za-z]+)?");

    private final File dir;

    Kept(File dir) {
        this.dir = dir;
    }

    /** The same for every size. The original stays what it is. Null for cut pictures such as faces. */
    private static String name(HttpUrl canonical) {
        Matcher m = SIZED.matcher(canonical.encodedPath());
        if (!m.matches()) return null;
        String copy = ByteString.encodeUtf8(m.group(2)).sha256().hex();
        return m.group(1).equals("originals") ? copy + "-original" : copy;
    }

    /** Null when there is no copy. */
    ImageReply open(HttpUrl canonical) {
        String name = name(canonical);
        if (name == null) return null;
        try {
            BufferedInputStream in = new BufferedInputStream(new FileInputStream(new File(dir, name)));
            in.mark(MediaType.HEAD);
            byte[] head = new byte[MediaType.HEAD];
            int n = Math.max(0, in.read(head));
            in.reset();
            MediaType type = MediaType.of(java.util.Arrays.copyOf(head, n));
            if (type != null && type.isImage()) return new ImageReply(200, type.mime, in);
            in.close();
        } catch (IOException e) {
            // Not there, or no longer readable.
        }
        return null;
    }

    boolean needs(HttpUrl canonical) {
        String name = name(canonical);
        return name != null && !new File(dir, name).exists();
    }

    /** What is free on the phone, in bytes. */
    long free(ToLongFunction<File> of) {
        // Nothing can be said about a folder that is not there.
        return dir.isDirectory() || dir.mkdirs() ? of.applyAsLong(dir) : 0;
    }

    /** Not visible to open() before all of it is there. */
    void add(HttpUrl canonical, ImageReply picture) throws IOException {
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("no folder");
        File part = File.createTempFile("new", null, dir);
        try {
            try (OutputStream out = new FileOutputStream(part)) {
                byte[] b = new byte[32 << 10];
                for (int n; (n = picture.body.read(b)) != -1; ) out.write(b, 0, n);
            }
            if (!part.renameTo(new File(dir, name(canonical)))) throw new IOException("not renamed");
        } finally {
            part.delete();
        }
    }

    void deleteOthers(Collection<HttpUrl> wanted) {
        Set<String> names = new HashSet<>();
        for (HttpUrl u : wanted) names.add(name(u));
        File[] all = dir.listFiles();
        if (all != null) for (File f : all) if (!names.contains(f.getName())) f.delete();
    }
}
