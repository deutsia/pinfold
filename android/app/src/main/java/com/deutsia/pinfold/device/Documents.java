package com.deutsia.pinfold.device;

import android.content.ContentResolver;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;
import android.system.StructStatVfs;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;

/** Reads and writes the file the user picked. It may lie on the phone or with a cloud provider. */
final class Documents {
    private Documents() {}

    /** Throws unless everything was written. A new file is deleted then, one that had something in it never is. */
    static void write(ContentResolver resolver, Uri uri, File text) throws IOException {
        boolean isNew = isEmpty(resolver, uri);
        boolean done = false;
        try (FileInputStream in = new FileInputStream(text)) {
            long bytes = text.length();
            // Opening it for writing empties it, so an older backup would be lost for nothing.
            if (!isNew && !hasRoom(resolver, uri, bytes)) throw new DeviceException("STORAGE_FULL");
            try (ParcelFileDescriptor file = resolver.openFileDescriptor(uri, "wt")) {
                if (file == null) throw new IOException("no file");
                FileOutputStream out = new FileOutputStream(file.getFileDescriptor());
                byte[] buffer = new byte[64 * 1024];
                for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
                StructStat stat = Os.fstat(file.getFileDescriptor());
                // Cloud providers hand out a pipe, which has no size and cannot be synced.
                if (OsConstants.S_ISREG(stat.st_mode)) {
                    out.getFD().sync();
                    if (stat.st_size != bytes) throw new IOException("size differs");
                }
                if (file.canDetectErrors()) file.checkError();
            }
            done = true;
        } catch (ErrnoException | RuntimeException e) {
            throw new IOException(e);
        } finally {
            if (!done && isNew) discard(resolver, uri);
        }
    }

    /** False as well when it is not known, as with most cloud providers. */
    private static boolean isEmpty(ContentResolver resolver, Uri uri) {
        try (ParcelFileDescriptor file = resolver.openFileDescriptor(uri, "r")) {
            return file != null && file.getStatSize() == 0;
        } catch (IOException | RuntimeException e) {
            return false;
        }
    }

    /** False only when it is certain that this many bytes don't fit in the place of the file. */
    private static boolean hasRoom(ContentResolver resolver, Uri uri, long bytes) {
        try (ParcelFileDescriptor file = resolver.openFileDescriptor(uri, "r")) {
            // Below zero for the pipe of a cloud provider.
            if (file == null || file.getStatSize() < 0) return true;
            StructStatVfs disk = Os.fstatvfs(file.getFileDescriptor());
            return disk == null || disk.f_bavail * disk.f_frsize + file.getStatSize() >= bytes;
        } catch (ErrnoException | IOException | RuntimeException e) {
            return true;
        }
    }

    static void discardEmpty(ContentResolver resolver, Uri uri) {
        if (isEmpty(resolver, uri)) discard(resolver, uri);
    }

    private static void discard(ContentResolver resolver, Uri uri) {
        try {
            DocumentsContract.deleteDocument(resolver, uri);
        } catch (Exception e) {
            // Not every provider can delete.
        }
    }

    static Parts.Source read(ContentResolver resolver, Uri uri, long maxBytes) throws IOException {
        try {
            InputStream in = resolver.openInputStream(uri);
            if (in == null) throw new IOException("no file");
            return new Parts.Source(in, maxBytes);
        } catch (RuntimeException e) {
            throw new IOException(e);
        }
    }
}
