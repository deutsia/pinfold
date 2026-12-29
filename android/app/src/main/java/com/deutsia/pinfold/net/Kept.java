package com.deutsia.pinfold.net;

import java.io.BufferedInputStream;
import java.io.Closeable;
import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.ToLongFunction;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import okhttp3.HttpUrl;
import okio.ByteString;

/** One copy of each saved picture, so that the library also has its pictures without a connection. */
final class Kept {
    /** Pinterest has the same picture in several sizes: /236x/ab/c.jpg, /736x/ab/c.jpg, /originals/ab/c.png. */
    private static final Pattern SIZED = Pattern.compile("/(\\d+x|originals)/(.+?)(?:\\.[A-Za-z]+)?");

    /** Stands before the picture in its file, followed by who sent it and by the width in the address it came from. */
    private static final String STAMP = "Pinfold";
    private static final int STAMP_BYTES = STAMP.length() + 1 + 4;
    static final char PINTEREST = 'P';
    /** It may have sent anything instead of the picture. */
    static final char INSTANCE = 'I';
    /** Wide enough for everything. */
    private static final int ANY = Integer.MAX_VALUE;
    /** Every picture can be had in this width. */
    private static final int USUAL = 736;
    /** The only larger one besides the original. */
    private static final int LARGE = 1200;

    /** The widths that Pinterest makes. It does not enlarge, so any other one is the whole width of the picture. */
    private static final Set<Integer> SIZES = Set.of(170, 192, 222, 236, 474, 564, 736);

    /** Ends the name of an original. */
    private static final String ORIGINAL = "-original";
    /** Ends the name of a note that a picture is gone. */
    private static final String GONE = ".gone";
    private static final long GONE_MS = 28L * 24 * 60 * 60 * 1000;
    private static final long GONE_INSTANCE_MS = 24L * 60 * 60 * 1000;

    /** Of the copy in a file. */
    private static final class Stamp {
        final char from;
        final int width;

        Stamp(char from, int width) {
            this.from = from;
            this.width = width;
        }
    }

    private final File dir;
    private final File waitingFile;
    /** The names of all saved pictures. */
    private final Set<String> wanted = ConcurrentHashMap.newKeySet();
    /**
     * Those that were saved before an instance was last turned on or off, by picture(). They are fetched only when
     * somebody looks at them. Null until it was read.
     */
    private Set<String> waiting;

    Kept(File dir) {
        this.dir = dir;
        this.waitingFile = new File(dir.getPath() + "-waiting");
    }

    /** These are saved. With `all` no others are. With `wait` they were saved before an instance was turned on or off. */
    synchronized void want(Collection<HttpUrl> saved, boolean all, boolean wait) {
        Set<String> names = names(saved);
        if (all) wanted.retainAll(names);
        wanted.addAll(names);
        Set<String> pictures = pictures(names);
        boolean changed = all && waiting().retainAll(pictures);
        if (wait) changed |= waiting().addAll(pictures);
        if (changed) storeWaiting();
    }

    /** An instance was turned on or off. */
    synchronized void routeSwitched() {
        if (waiting().addAll(pictures(wanted))) storeWaiting();
    }

    boolean isWanted(HttpUrl canonical) {
        String name = name(canonical);
        return name != null && wanted.contains(name);
    }

    /** It is not to be fetched before somebody looks at it. */
    synchronized boolean waits(HttpUrl canonical) {
        String name = name(canonical);
        return name != null && waiting().contains(picture(name));
    }

    /**
     * From a name(): the same for the original, too. Which of the two is asked for changes with the width of the screen
     * and with Less data.
     */
    private static String picture(String name) {
        return name.replace(ORIGINAL, "");
    }

    private static Set<String> pictures(Collection<String> names) {
        Set<String> pictures = new HashSet<>();
        for (String name : names) pictures.add(picture(name));
        return pictures;
    }

    private Set<String> waiting() {
        if (waiting != null) return waiting;
        waiting = new HashSet<>();
        try {
            if (waitingFile.exists()) waiting.addAll(Files.readAllLines(waitingFile.toPath()));
        } catch (IOException e) {
            // Then they are fetched like all others.
        }
        return waiting;
    }

    private void storeWaiting() {
        File part = new File(waitingFile.getPath() + ".new");
        try {
            Files.createDirectories(dir.toPath());
            Files.write(part.toPath(), waiting);
            if (!part.renameTo(waitingFile)) throw new IOException("not renamed");
        } catch (IOException e) {
            // It holds until the app is closed.
            part.delete();
        }
    }

    /** The same for every size. The original stays what it is. Null for cut pictures such as faces. */
    static String name(HttpUrl canonical) {
        Matcher m = SIZED.matcher(canonical.encodedPath());
        if (!m.matches()) return null;
        String copy = ByteString.encodeUtf8(m.group(2)).sha256().hex();
        return m.group(1).equals("originals") ? copy + ORIGINAL : copy;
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
            InputStream in = picture(file);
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

    /** The copy, or one of the original of this picture, or the other way round. Null when there is neither. */
    ImageReply openAny(HttpUrl canonical) {
        ImageReply copy = open(canonical);
        if (copy != null) return copy;
        String path = canonical.encodedPath();
        String size = path.startsWith("/originals/") ? "/" + USUAL + "x/" : "/originals/";
        return open(canonical.newBuilder().encodedPath(path.replaceFirst("^/(\\d+x|originals)/", size)).build());
    }

    /** Null when there is none. */
    private static Stamp stamped(InputStream in) throws IOException {
        byte[] b = new byte[STAMP_BYTES];
        int n = 0;
        for (int i; n < b.length && (i = in.read(b, n, b.length - n)) != -1; ) n += i;
        int end = STAMP.length();
        if (n < b.length || !new String(b, 0, end, StandardCharsets.ISO_8859_1).equals(STAMP)) return null;
        return new Stamp((char) b[end], ByteBuffer.wrap(b, end + 1, 4).getInt());
    }

    private static Stamp stampOf(File file) throws IOException {
        try (InputStream in = new FileInputStream(file)) {
            Stamp stamp = stamped(in);
            if (stamp != null) return stamp;
        }
        // Versions up to 0.2.15 noted nothing.
        try (DataInputStream in = new DataInputStream(new BufferedInputStream(new FileInputStream(file)))) {
            int width = jpegWidth(in);
            if (width > USUAL && width != ANY) return new Stamp('?', LARGE);
            return new Stamp('?', SIZES.contains(width) ? width : ANY);
        }
    }

    boolean isMissing(HttpUrl canonical) {
        File file = file(canonical);
        // Empty when the phone went off while it was written.
        return file != null && file.length() == 0;
    }

    /** There is a copy, and it is of a smaller size than this one. */
    boolean isSmaller(HttpUrl canonical) {
        File file = file(canonical);
        int wanted = width(canonical);
        if (file == null || wanted == ANY || file.length() == 0) return false;
        try {
            return stampOf(file).width < wanted;
        } catch (IOException e) {
            return false;
        }
    }

    /** What `from` sends for this address is better than what is there. An instance never replaces what may be Pinterest's. */
    boolean isBetter(HttpUrl canonical, char from) {
        if (isMissing(canonical)) return true;
        return isSmaller(canonical) && (from == PINTEREST || sender(canonical) == INSTANCE);
    }

    /** There is a copy, and it did not come from Pinterest itself, or nobody knows. */
    boolean isDoubtful(HttpUrl canonical) {
        File file = file(canonical);
        return file != null && file.length() > 0 && sender(canonical) != PINTEREST;
    }

    private char sender(HttpUrl canonical) {
        try {
            return stampOf(file(canonical)).from;
        } catch (IOException e) {
            return '?';
        }
    }

    /** The address to replace a copy from, so that the new one is not smaller. */
    HttpUrl renewal(HttpUrl canonical) {
        int width = width(canonical);
        if (width == ANY) return canonical;
        int now = ANY;
        try {
            now = stampOf(file(canonical)).width;
        } catch (IOException e) {
            // As with one that tells nothing.
        }
        width = Math.max(width, now == ANY ? USUAL : now);
        return canonical.newBuilder().encodedPath(canonical.encodedPath().replaceFirst("^/\\d+x/", "/" + width + "x/")).build();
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

    /** A picture on its way into its file. Not visible to open() before all of it is there. */
    final class Part implements Closeable {
        private final HttpUrl canonical;
        private final char from;
        private final File file;
        private final FileOutputStream out;

        Part(HttpUrl canonical, char from) throws IOException {
            this.canonical = canonical;
            this.from = from;
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("no folder");
            file = File.createTempFile("new", null, dir);
            try {
                out = new FileOutputStream(file);
            } catch (IOException e) {
                file.delete();
                throw e;
            }
            try {
                out.write((STAMP + from).getBytes(StandardCharsets.ISO_8859_1));
                out.write(ByteBuffer.allocate(4).putInt(width(canonical)).array());
            } catch (IOException e) {
                close();
                throw e;
            }
        }

        void write(byte[] b, int off, int n) throws IOException {
            out.write(b, off, n);
        }

        private void writeAll(InputStream in) throws IOException {
            byte[] b = new byte[32 << 10];
            for (int n; (n = in.read(b)) != -1; ) write(b, 0, n);
        }

        /** All of it is there. Does nothing when a better copy came meanwhile. */
        void finish() throws IOException {
            synchronized (Kept.this) {
                if (isBetter(canonical, from)) take();
            }
        }

        private void take() throws IOException {
            File old = file(canonical);
            // Otherwise the phone can go off with the old one gone and the new one not on the disk.
            if (old.length() > 0) out.getFD().sync();
            out.close();
            if (!file.renameTo(old)) throw new IOException("not renamed");
            note(canonical).delete();
        }

        @Override
        public void close() throws IOException {
            try {
                out.close();
            } finally {
                // Gone already when it has become the copy.
                file.delete();
            }
        }
    }

    /** Takes the place of a smaller one. */
    void add(HttpUrl canonical, ImageReply picture, char from) throws IOException {
        try (Part part = new Part(canonical, from)) {
            part.writeAll(picture.body);
            part.finish();
        }
    }

    /** Pinterest's own picture takes the place of a doubtful or smaller one. False when it is the same. */
    boolean renew(HttpUrl canonical, ImageReply picture) throws IOException {
        try (Part part = new Part(canonical, PINTEREST)) {
            part.writeAll(picture.body);
            synchronized (this) {
                if (!isDoubtful(canonical) && !isSmaller(canonical)) return false;
                boolean same = samePicture(part.file, file(canonical));
                part.take();
                return !same;
            }
        }
    }

    private static boolean samePicture(File a, File b) throws IOException {
        try (InputStream one = picture(a); InputStream two = picture(b)) {
            int n;
            do {
                n = one.read();
                if (n != two.read()) return false;
            } while (n != -1);
            return true;
        }
    }

    /** Without the stamp. */
    private static InputStream picture(File file) throws IOException {
        InputStream in = new BufferedInputStream(new FileInputStream(file));
        in.mark(STAMP_BYTES);
        if (stamped(in) == null) in.reset();
        return in;
    }

    /** The same picture, which also becomes the copy once it was read to its end. */
    ImageReply copying(HttpUrl canonical, ImageReply picture, char from, Runnable then) {
        Part part;
        try {
            part = new Part(canonical, from);
        } catch (IOException e) {
            return picture;
        }
        return new ImageReply(picture.status, picture.mime, new Copying(picture.body, part, then), picture.sent);
    }

    private static final class Copying extends FilterInputStream {
        private final Runnable then;
        /** Null when it is over. A copy that fails must not disturb the picture on the screen. */
        private Part part;

        Copying(InputStream in, Part part, Runnable then) {
            super(in);
            this.part = part;
            this.then = then;
        }

        private void drop() {
            Part p = part;
            part = null;
            try {
                if (p != null) p.close();
            } catch (IOException e) {
                // There is no copy, then.
            }
        }

        @Override
        public int read() throws IOException {
            byte[] b = new byte[1];
            return read(b, 0, 1) == -1 ? -1 : b[0] & 0xFF;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            int n;
            try {
                n = super.read(b, off, len);
            } catch (IOException e) {
                drop();
                throw e;
            }
            if (part == null) return n;
            try {
                if (n > 0) part.write(b, off, n);
                if (n == -1) {
                    part.finish();
                    drop();
                    then.run();
                }
            } catch (IOException e) {
                drop();
            }
            return n;
        }

        @Override
        public long skip(long n) throws IOException {
            // It would lack a piece.
            drop();
            return super.skip(n);
        }

        @Override
        public void close() throws IOException {
            drop();
            super.close();
        }
    }

    private static Set<String> names(Collection<HttpUrl> pictures) {
        Set<String> names = new HashSet<>();
        for (HttpUrl u : pictures) {
            String name = name(u);
            if (name != null) names.add(name);
        }
        return names;
    }

    /** Until a picture has the copy that is wanted now, one of its original stays, and the other way round. */
    void deleteOthers(Collection<HttpUrl> wanted) {
        Set<String> names = names(wanted);
        for (String name : List.copyOf(names)) {
            if (new File(dir, name).length() == 0) names.add(name.endsWith(ORIGINAL) ? picture(name) : name + ORIGINAL);
        }
        File[] all = dir.listFiles();
        if (all != null) for (File f : all) if (!names.contains(f.getName().replace(GONE, ""))) f.delete();
    }
}
