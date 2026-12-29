package com.deutsia.pinfold.device;

import android.content.Context;

import com.deutsia.pinfold.net.Fetched;
import com.deutsia.pinfold.net.Router;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.util.List;
import java.util.Set;

/** Gets one file through the router and checks what it really is. */
final class Downloads {
    static final long MAX_IMAGE = 40L * 1024 * 1024;
    static final long MAX_VIDEO = 300L * 1024 * 1024;
    /** The next address would fail the same way, and through I2P every attempt takes up to a minute. */
    private static final Set<String> FINAL = Set.of("BLOCKED", "ROUTE_DOWN", "OFFLINE", "CANCELLED", "STORAGE_FULL");

    interface Source {
        Fetched fetch(String url, long maxBytes) throws IOException;
    }

    interface Use<T> {
        T run(Media media) throws IOException;
    }

    /** A checked file. It is deleted when Use returns. */
    record Media(File file, FileType type, int index) {
        void writeTo(OutputStream out) throws IOException {
            try (FileInputStream in = new FileInputStream(file); FileChannel channel = in.getChannel()) {
                if (type.video) {
                    byte[] buffer = new byte[64 * 1024];
                    for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
                } else {
                    ImageCleaner.clean(type, channel.map(FileChannel.MapMode.READ_ONLY, 0, channel.size()), out);
                }
            }
        }
    }

    private Downloads() {}

    static Source router(Context context) {
        return Router.get(context).files()::fetch;
    }

    /** Hands the first address that gives a usable file to use. A damaged picture counts as not usable. */
    static <T> T first(Source source, List<String> urls, boolean video, Use<T> use) throws IOException {
        if (urls.isEmpty()) throw new DeviceException("NOT_ALLOWED");
        String code = "BAD_CONTENT";
        for (int i = 0; i < urls.size(); i++) {
            File file = null;
            try {
                file = source.fetch(urls.get(i), video ? MAX_VIDEO : MAX_IMAGE).file;
                FileType type = typeOf(file);
                if (type == null || type.video != video) throw new DeviceException("BAD_CONTENT");
                return use.run(new Media(file, type, i));
            } catch (IOException e) {
                String why = DeviceException.codeOf(e);
                // An address that does not exist says less than one that broke off and may work the next time.
                if (code.equals("BAD_CONTENT") || FINAL.contains(why)) code = why;
                if (FINAL.contains(why)) break;
            } finally {
                if (file != null) file.delete();
            }
        }
        throw new DeviceException(code);
    }

    private static FileType typeOf(File file) throws IOException {
        byte[] head = new byte[32];
        try (FileInputStream in = new FileInputStream(file)) {
            int n = Math.max(in.read(head), 0);
            return FileType.of(ByteBuffer.wrap(head, 0, n));
        }
    }
}
