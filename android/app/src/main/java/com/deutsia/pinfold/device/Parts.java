package com.deutsia.pinfold.device;

import java.io.Closeable;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.Reader;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.UUID;

/**
 * Texts on their way between the page and a file. A backup of a large library is too much for the memory in one piece:
 * the bridge needs several copies of each message.
 */
final class Parts {
    /** In the cache, and no other app can read it. */
    static final String DIR = "parts";
    static final int LENGTH = 1_000_000;

    private Parts() {}

    /** Adds to the file of this name, or to a new one without a name. Returns the name. */
    static String add(File cacheDir, String name, String text) throws IOException {
        File file;
        if (name == null) {
            File dir = new File(cacheDir, DIR);
            Files.createDirectories(dir.toPath());
            file = new File(dir, UUID.randomUUID().toString());
        } else {
            file = get(cacheDir, name);
        }
        boolean done = false;
        try (FileOutputStream out = new FileOutputStream(file, true)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
            done = true;
        } finally {
            if (!done) file.delete();
        }
        return file.getName();
    }

    static File get(File cacheDir, String name) throws DeviceException {
        File file = name != null && name.matches("[0-9a-f-]{36}") ? new File(new File(cacheDir, DIR), name) : null;
        if (file == null || !file.isFile()) throw new DeviceException("BAD_CONTENT");
        return file;
    }

    static void discard(File cacheDir, String name) {
        try {
            get(cacheDir, name).delete();
        } catch (DeviceException e) {
            // Nothing there.
        }
    }

    /** A text that is read part by part. */
    static final class Source implements Closeable {
        final String name = UUID.randomUUID().toString();
        private final Reader in;
        private boolean started;

        Source(InputStream file, long maxBytes) {
            in = new InputStreamReader(new Limited(file, maxBytes), StandardCharsets.UTF_8.newDecoder());
        }

        /** Empty at the end. Never ends between the two halves of a character, which the bridge would not carry. */
        String next() throws IOException {
            char[] part = new char[LENGTH + 1];
            int n = 0;
            try {
                for (int i; n < LENGTH && (i = in.read(part, n, LENGTH - n)) >= 0; ) n += i;
                if (n > 0 && Character.isHighSurrogate(part[n - 1]) && in.read(part, n, 1) == 1) n++;
            } catch (CharacterCodingException e) {
                throw new DeviceException("BAD_CONTENT");
            }
            int from = !started && n > 0 && part[0] == '\uFEFF' ? 1 : 0;
            started = true;
            return new String(part, from, n - from);
        }

        @Override
        public void close() throws IOException {
            in.close();
        }
    }

    private static final class Limited extends FilterInputStream {
        private long left;

        Limited(InputStream in, long max) {
            super(in);
            left = max;
        }

        @Override
        public int read() throws IOException {
            byte[] one = new byte[1];
            return read(one, 0, 1) < 0 ? -1 : one[0] & 0xFF;
        }

        @Override
        public int read(byte[] b, int from, int length) throws IOException {
            int n = super.read(b, from, length);
            if (n > 0 && (left -= n) < 0) throw new DeviceException("TOO_LARGE");
            return n;
        }
    }
}
