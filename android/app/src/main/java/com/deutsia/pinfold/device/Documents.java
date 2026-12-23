package com.deutsia.pinfold.device;

import android.content.ContentResolver;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;

import java.io.ByteArrayOutputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;

/** Reads and writes the file the user picked. It may lie on the phone or with a cloud provider. */
final class Documents {
    private Documents() {}

    /** Throws unless everything was written. An unfinished file is deleted. */
    static void write(ContentResolver resolver, Uri uri, String text) throws IOException {
        boolean done = false;
        try {
            byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
            try (ParcelFileDescriptor file = resolver.openFileDescriptor(uri, "wt")) {
                if (file == null) throw new IOException("no file");
                FileOutputStream out = new FileOutputStream(file.getFileDescriptor());
                out.write(bytes);
                StructStat stat = Os.fstat(file.getFileDescriptor());
                // Cloud providers hand out a pipe, which has no size and cannot be synced.
                if (OsConstants.S_ISREG(stat.st_mode)) {
                    out.getFD().sync();
                    if (stat.st_size != bytes.length) throw new IOException("size differs");
                }
                if (file.canDetectErrors()) file.checkError();
            }
            done = true;
        } catch (ErrnoException | RuntimeException e) {
            throw new IOException(e);
        } finally {
            if (!done) discard(resolver, uri);
        }
    }

    static void discard(ContentResolver resolver, Uri uri) {
        try {
            DocumentsContract.deleteDocument(resolver, uri);
        } catch (Exception e) {
            // Not every provider can delete.
        }
    }

    static String read(ContentResolver resolver, Uri uri, long maxBytes) throws IOException {
        try (InputStream in = resolver.openInputStream(uri)) {
            if (in == null) throw new IOException("no file");
            return read(in, maxBytes);
        } catch (RuntimeException e) {
            throw new IOException(e);
        }
    }

    static String read(InputStream in, long maxBytes) throws IOException {
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        byte[] buffer = new byte[64 * 1024];
        for (int n; (n = in.read(buffer)) >= 0; ) {
            if (all.size() + (long) n > maxBytes) throw new DeviceException("TOO_LARGE");
            all.write(buffer, 0, n);
        }
        try {
            String text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(all.toByteArray())).toString();
            return text.startsWith("\uFEFF") ? text.substring(1) : text;
        } catch (CharacterCodingException e) {
            throw new DeviceException("BAD_CONTENT");
        }
    }
}
