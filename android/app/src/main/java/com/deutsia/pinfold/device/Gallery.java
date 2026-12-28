package com.deutsia.pinfold.device;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;

import androidx.annotation.RequiresApi;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.time.LocalDateTime;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/** Puts a file into Pictures/Pinfold or Movies/Pinfold. Other apps never see an unfinished one. */
final class Gallery {
    private static final String ALBUM = "Pinfold";

    private static final int SCAN_SECONDS = 2;

    /** `folder` is as people see it on the phone. `uri` opens the file, and is null when Android does not tell it in time. */
    record Saved(String name, long bytes, String folder, Uri uri) {}

    private Gallery() {}

    static Saved save(Context context, Downloads.Media media) throws IOException {
        String name = Names.forMedia(media.type(), LocalDateTime.now());
        try {
            return Build.VERSION.SDK_INT >= 29
                ? insert(context.getContentResolver(), media, name)
                : writeFile(context, media, name);
        } catch (RuntimeException e) {
            // MediaStore reports trouble with several kinds of unchecked exception.
            throw new IOException(e);
        }
    }

    /** For the phone's own app for pictures or videos. The page can only open what MediaStore has, and nothing else. */
    static Intent view(ContentResolver resolver, Uri uri) throws IOException {
        if (!ContentResolver.SCHEME_CONTENT.equals(uri.getScheme()) || !MediaStore.AUTHORITY.equals(uri.getAuthority())) {
            throw new DeviceException("NOT_ALLOWED");
        }
        String type = typeOf(resolver, uri);
        if (!type.startsWith("image/") && !type.startsWith("video/")) throw new DeviceException("NOT_ALLOWED");
        // MediaStore can still list a file that was deleted.
        try (ParcelFileDescriptor file = resolver.openFileDescriptor(uri, "r")) {
            if (file == null) throw new DeviceException("GONE");
        } catch (FileNotFoundException e) {
            throw new DeviceException("GONE");
        }
        // In a task of its own: in Pinfold's, recent apps would show the picture on Pinfold's card, and open it past the app
        // lock. Always a new one, so that Back leads to Pinfold also when the gallery is open already.
        return new Intent(Intent.ACTION_VIEW).setDataAndType(uri, type).addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_MULTIPLE_TASK);
    }

    private static String typeOf(ContentResolver resolver, Uri uri) throws DeviceException {
        // Since Android 11 a deleted file can lie in the trash for a while.
        String[] columns = Build.VERSION.SDK_INT >= 30
            ? new String[] {MediaStore.MediaColumns.MIME_TYPE, MediaStore.MediaColumns.IS_TRASHED}
            : new String[] {MediaStore.MediaColumns.MIME_TYPE};
        try (Cursor c = resolver.query(uri, columns, null, null, null)) {
            if (c == null || !c.moveToFirst() || c.getString(0) == null) throw new DeviceException("GONE");
            if (columns.length > 1 && c.getInt(1) == 1) throw new DeviceException("GONE");
            return c.getString(0);
        }
    }

    private static String folder(FileType type) {
        return (type.video ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES) + "/" + ALBUM;
    }

    @RequiresApi(29)
    private static Saved insert(ContentResolver resolver, Downloads.Media media, String name) throws IOException {
        Uri collection = media.type().video
            ? MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            : MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        values.put(MediaStore.MediaColumns.MIME_TYPE, media.type().mime);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, folder(media.type()));
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri row = resolver.insert(collection, values);
        if (row == null) throw new IOException("no row");
        boolean done = false;
        try {
            long bytes;
            try (ParcelFileDescriptor file = resolver.openFileDescriptor(row, "w")) {
                if (file == null) throw new IOException("no file");
                try (FileOutputStream out = new FileOutputStream(file.getFileDescriptor())) {
                    media.writeTo(out);
                    bytes = out.getChannel().size();
                    out.getFD().sync();
                }
            }
            ContentValues finished = new ContentValues();
            finished.put(MediaStore.MediaColumns.IS_PENDING, 0);
            if (resolver.update(row, finished, null, null) != 1) throw new IOException("not published");
            done = true;
            return new Saved(nameOf(resolver, row, name), bytes, folder(media.type()), row);
        } finally {
            if (!done) {
                try {
                    resolver.delete(row, null, null);
                } catch (RuntimeException e) {
                    // The first error matters more. Android removes unfinished rows after a week.
                }
            }
        }
    }

    /** MediaStore may have changed the name to keep it unique. */
    private static String nameOf(ContentResolver resolver, Uri row, String fallback) {
        try (Cursor c = resolver.query(row, new String[] {MediaStore.MediaColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
        } catch (RuntimeException e) {
            // The file is saved, whatever it is called.
        }
        return fallback;
    }

    @SuppressWarnings("deprecation")
    private static Saved writeFile(Context context, Downloads.Media media, String name) throws IOException {
        if (!Environment.MEDIA_MOUNTED.equals(Environment.getExternalStorageState())) throw new IOException("no storage");
        File dir = Environment.getExternalStoragePublicDirectory(folder(media.type()));
        if (!dir.isDirectory() && !dir.mkdirs() && !dir.isDirectory()) throw new IOException("no folder");
        File file = write(dir, media, name);
        return new Saved(file.getName(), file.length(), folder(media.type()), scan(context, file, media.type().mime));
    }

    /** Tells the galleries about the file. Not on the main thread, where the answer would never come. */
    private static Uri scan(Context context, File file, String mime) {
        CompletableFuture<Uri> found = new CompletableFuture<>();
        MediaScannerConnection.scanFile(
            context, new String[] {file.getPath()}, new String[] {mime}, (path, uri) -> found.complete(uri));
        try {
            return found.get(SCAN_SECONDS, TimeUnit.SECONDS);
        } catch (InterruptedException | ExecutionException | TimeoutException e) {
            // The file is saved, it only can't be opened from here.
            return null;
        }
    }

    static File write(File dir, Downloads.Media media, String name) throws IOException {
        // Galleries skip names that start with a dot.
        File unfinished = File.createTempFile(".unfinished-", null, dir);
        File target = null;
        boolean done = false;
        try {
            try (FileOutputStream out = new FileOutputStream(unfinished)) {
                media.writeTo(out);
                out.getFD().sync();
            }
            target = reserve(dir, name);
            if (!unfinished.renameTo(target)) throw new IOException("not renamed");
            done = true;
            return target;
        } finally {
            if (!done) {
                unfinished.delete();
                if (target != null) target.delete();
            }
        }
    }

    /** Creates an empty file under the first free name, so nothing that exists is overwritten. */
    private static File reserve(File dir, String name) throws IOException {
        int dot = name.lastIndexOf('.');
        for (int i = 1; i < 1000; i++) {
            File file = new File(dir, i == 1 ? name : name.substring(0, dot) + " (" + (i - 1) + ")" + name.substring(dot));
            if (file.createNewFile()) return file;
        }
        throw new IOException("no free name");
    }
}
