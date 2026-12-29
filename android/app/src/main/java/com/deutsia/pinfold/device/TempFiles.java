package com.deutsia.pinfold.device;

import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import androidx.core.content.FileProvider;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.util.UUID;

/** Files other apps may read for a short time: cache/clipboard and cache/share, as listed in res/xml/file_paths.xml. */
final class TempFiles {
    static final String CLIPBOARD = "clipboard";
    static final String SHARE = "share";
    static final long LIFETIME_MS = 10 * 60 * 1000;

    interface Content {
        void writeTo(OutputStream out) throws IOException;
    }

    private static boolean cleaned;

    private TempFiles() {}

    /** Deletes everything an earlier process left behind. Later calls do nothing, so a fresh copy survives a new activity. */
    static synchronized void cleanOnce(Context context) {
        if (cleaned) return;
        cleaned = true;
        delete(new File(context.getCacheDir(), CLIPBOARD));
        delete(new File(context.getCacheDir(), SHARE));
        delete(new File(context.getCacheDir(), Parts.DIR));
    }

    /** Call deleteLater() once it is handed over. */
    static Uri create(Context context, String kind, String name, Content content) throws IOException {
        // The receiving app sees the file name, so the random part goes into a folder of its own.
        File dir = new File(new File(context.getCacheDir(), kind), UUID.randomUUID().toString());
        Files.createDirectories(dir.toPath());
        boolean done = false;
        try {
            File file = new File(dir, name);
            try (FileOutputStream out = new FileOutputStream(file)) {
                content.writeTo(out);
            }
            Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", file);
            done = true;
            return uri;
        } finally {
            if (!done) delete(dir);
        }
    }

    /** With a file from create(). */
    static void deleteLater(Context context, String kind, Uri uri) {
        // The last two are its own folder and its name.
        File dir = new File(new File(context.getCacheDir(), kind), uri.getPathSegments().get(uri.getPathSegments().size() - 2));
        new Handler(Looper.getMainLooper()).postDelayed(() -> delete(dir), LIFETIME_MS);
    }

    static void delete(File file) {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) delete(child);
        file.delete();
    }
}
