package com.deutsia.pinfold.net;

import java.io.BufferedInputStream;
import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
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

    /** Stands before the picture in its file, followed by the width in the address it came from. */
    private static final String STAMP = "Pinfold1";
    /** Wide enough for everything. */
    private static final int ANY = Integer.MAX_VALUE;
    private static final int NO_STAMP = -1;

    /** The widths that Pinterest makes. It does not enlarge, so any other one is the whole width of the picture. */
    private static final Set<Integer> SIZES = Set.of(170, 192, 222, 236, 474, 564, 736);

    /** Ends the name of a note that a picture is gone. */
    private static final String GONE = ".gone";
    private static final long GONE_MS = 28L * 24 * 60 * 60 * 1000;
    private static final long GONE_INSTANCE_MS = 24L * 60 * 60 * 1000;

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

    private File file(HttpUrl canonical) {
        String name = name(canonical);
        return name == null ? null : new File(dir, name);
    }

    /** The width in the address. */
    private static int width(HttpUrl canonical) {
        Matcher m = SIZED.matcher(canonical.encodedPath());
        return m.matches() && m.group(1).matches("\\d{1,5}x") ? Integer.parseInt(m.group(1).replace("x", "")) : ANY;
    }

    /** Null when there is no copy. */
    ImageReply open(HttpUrl canonical) {
        File file = file(canonical);
        if (file == null) return null;
        try {
            BufferedInputStream in = new BufferedInputStream(new FileInputStream(file));
            in.mark(STAMP.length() + 4);
            if (stamped(in) == NO_STAMP) in.reset();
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

    /** The width after the stamp, or NO_STAMP. */
    private static int stamped(InputStream in) throws IOException {
        byte[] b = new byte[STAMP.length() + 4];
        int n = 0;
        for (int i; n < b.length && (i = in.read(b, n, b.length - n)) != -1; ) n += i;
        ByteBuffer all = ByteBuffer.wrap(b);
        byte[] stamp = new byte[STAMP.length()];
        all.get(stamp);
        return n == b.length && new String(stamp, StandardCharsets.ISO_8859_1).equals(STAMP) ? all.getInt() : NO_STAMP;
    }

    boolean needs(HttpUrl canonical) {
        File file = file(canonical);
        return file != null && !file.exists();
    }

    /** There is a copy, and it is of a smaller size than this one. */
    boolean isSmaller(HttpUrl canonical) {
        File file = file(canonical);
        int wanted = width(canonical);
        if (file == null || wanted == ANY || !file.exists()) return false;
        try {
            int width;
            try (InputStream in = new FileInputStream(file)) {
                width = stamped(in);
            }
            if (width == NO_STAMP) {
                // Versions up to 0.2.15 did not note the size.
                try (DataInputStream in = new DataInputStream(new BufferedInputStream(new FileInputStream(file)))) {
                    width = jpegWidth(in);
                    if (!SIZES.contains(width)) return false;
                }
            }
            return width < wanted;
        } catch (IOException e) {
            return false;
        }
    }

    /** ANY for other kinds of pictures. */
    private static int jpegWidth(DataInputStream in) throws IOException {
        if (in.readUnsignedShort() != 0xFFD8) return ANY;
        while (in.readUnsignedByte() == 0xFF) {
            int marker = in.readUnsignedByte();
            int length = in.readUnsignedShort();
            if (length < 2) return ANY;
            boolean frame = marker >= 0xC0 && marker <= 0xCF && marker != 0xC4 && marker != 0xC8 && marker != 0xCC;
            if (!frame) {
                in.readFully(new byte[length - 2]);
                continue;
            }
            // Precision and height come first.
            in.readFully(new byte[3]);
            return in.readUnsignedShort();
        }
        return ANY;
    }

    private File note(HttpUrl canonical) {
        return new File(dir, name(canonical) + GONE);
    }

    /** Remembers that `from` does not have this picture: "" for Pinterest, or the address of an instance. */
    void noteGone(HttpUrl canonical, String from) {
        try {
            Files.write(note(canonical).toPath(), from.getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            // Then it is asked for again at the next start.
        }
    }

    /** It was not there a short time ago. Nobody else's answer counts. */
    boolean isGone(HttpUrl canonical, String from) {
        File note = note(canonical);
        // An instance may just have been in trouble itself.
        long age = System.currentTimeMillis() - note.lastModified();
        if (age < 0 || age > (from.isEmpty() ? GONE_MS : GONE_INSTANCE_MS)) return false;
        try {
            return new String(Files.readAllBytes(note.toPath()), StandardCharsets.UTF_8).equals(from);
        } catch (IOException e) {
            return false;
        }
    }

    /** What is free on the phone, in bytes. */
    long free(ToLongFunction<File> of) {
        // Nothing can be said about a folder that is not there.
        return dir.isDirectory() || dir.mkdirs() ? of.applyAsLong(dir) : 0;
    }

    /** Takes the place of a smaller one. Not visible to open() before all of it is there. */
    void add(HttpUrl canonical, ImageReply picture) throws IOException {
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("no folder");
        File part = File.createTempFile("new", null, dir);
        try {
            try (OutputStream out = new FileOutputStream(part)) {
                out.write(STAMP.getBytes(StandardCharsets.ISO_8859_1));
                out.write(ByteBuffer.allocate(4).putInt(width(canonical)).array());
                byte[] b = new byte[32 << 10];
                for (int n; (n = picture.body.read(b)) != -1; ) out.write(b, 0, n);
            }
            if (!part.renameTo(new File(dir, name(canonical)))) throw new IOException("not renamed");
            note(canonical).delete();
        } finally {
            part.delete();
        }
    }

    void deleteOthers(Collection<HttpUrl> wanted) {
        Set<String> names = new HashSet<>();
        for (HttpUrl u : wanted) names.add(name(u));
        File[] all = dir.listFiles();
        if (all != null) for (File f : all) if (!names.contains(f.getName().replace(GONE, ""))) f.delete();
    }
}
