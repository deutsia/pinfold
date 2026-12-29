package com.deutsia.pinfold.device;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import android.content.ContentProvider;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.ParcelFileDescriptor;

import com.deutsia.pinfold.net.Fetched;

import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowEnvironment;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Saving through MediaStore. The provider here is a small copy of its rules; the real one needs a phone. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = {29, 36}, application = android.app.Application.class)
public class GalleryTest {
    public static final class Media extends ContentProvider {
        static final Map<Long, ContentValues> ROWS = new HashMap<>();
        static File target;
        static boolean refusesUpdate;

        @Override
        public boolean onCreate() {
            return true;
        }

        @Override
        public Uri insert(Uri uri, ContentValues values) {
            long id = ROWS.size() + 1;
            values.put("collection", uri.toString());
            ROWS.put(id, values);
            return ContentUris.withAppendedId(uri, id);
        }

        @Override
        public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
            if (mode.equals("r")) return ParcelFileDescriptor.open(target, ParcelFileDescriptor.MODE_READ_ONLY);
            assertEquals(1, (int) ROWS.get(ContentUris.parseId(uri)).getAsInteger("is_pending"));
            // /dev/full cannot be truncated, only written to.
            boolean file = target.isFile();
            return ParcelFileDescriptor.open(
                target, file ? ParcelFileDescriptor.parseMode(mode) : ParcelFileDescriptor.MODE_WRITE_ONLY);
        }

        @Override
        public int update(Uri uri, ContentValues values, String selection, String[] args) {
            if (refusesUpdate) return 0;
            ROWS.get(ContentUris.parseId(uri)).putAll(values);
            return 1;
        }

        @Override
        public int delete(Uri uri, String selection, String[] args) {
            return ROWS.remove(ContentUris.parseId(uri)) == null ? 0 : 1;
        }

        @Override
        public Cursor query(Uri uri, String[] columns, String selection, String[] args, String order) {
            MatrixCursor c = new MatrixCursor(columns);
            ContentValues row = ROWS.get(ContentUris.parseId(uri));
            if (row == null) return c;
            MatrixCursor.RowBuilder cells = c.newRow();
            for (String column : columns) cells.add(column.equals("_display_name") ? "renamed.jpg" : row.get(column));
            return c;
        }

        @Override
        public String getType(Uri uri) {
            return "image/jpeg";
        }
    }

    @Rule
    public final TemporaryFolder tmp = new TemporaryFolder();

    private final Context context = RuntimeEnvironment.getApplication();

    @Before
    public void provider() throws IOException {
        Media.ROWS.clear();
        Media.refusesUpdate = false;
        Media.target = tmp.newFile();
        Robolectric.buildContentProvider(Media.class).create("media");
    }

    private Gallery.Saved save(String sample) throws IOException {
        byte[] bytes;
        try (InputStream in = GalleryTest.class.getResourceAsStream(sample)) {
            bytes = in.readAllBytes();
        }
        File file = tmp.newFile();
        Files.write(file.toPath(), bytes);
        return Downloads.first((url, max) -> new Fetched(null, file, "", ""), List.of("a"), false, m -> Gallery.save(context, m));
    }

    @Test
    public void publishesACleanPictureInTheAlbum() throws Exception {
        Gallery.Saved saved = save("baseline.jpg");
        assertEquals("renamed.jpg", saved.name());
        assertEquals(Media.target.length(), saved.bytes());
        assertEquals("Pictures/Pinfold", saved.folder());
        ContentValues row = Media.ROWS.get(1L);
        assertEquals(0, (int) row.getAsInteger("is_pending"));
        assertEquals("Pictures/Pinfold", row.getAsString("relative_path"));
        assertEquals("image/jpeg", row.getAsString("mime_type"));
        assertTrue(row.getAsString("collection").contains("/images/"));
        assertTrue(row.getAsString("_display_name").matches("picture-\\d{8}-\\d{6}(-\\d+)?\\.jpg"));
        assertFalse(new String(Files.readAllBytes(Media.target.toPath()), StandardCharsets.ISO_8859_1).contains("SECRET"));
    }

    @Test
    public void onlyADownloadThatIsStillThereCanBeOpened() throws Exception {
        Uri uri = save("baseline.jpg").uri();
        Intent view = Gallery.view(context.getContentResolver(), uri);
        assertEquals(Intent.ACTION_VIEW, view.getAction());
        assertEquals(uri, view.getData());
        assertEquals("image/jpeg", view.getType());
        // Never in Pinfold's own task: its card in recent apps would show the picture.
        assertEquals(
            Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_MULTIPLE_TASK,
            view.getFlags());

        for (String other : List.of("file:///sdcard/a.jpg", "https://media/1", "content://com.android.contacts/1", "content://media.evil/1", "x")) {
            assertEquals(other, "NOT_ALLOWED", refusal(Uri.parse(other)));
        }
        Media.ROWS.get(1L).put("mime_type", "application/pdf");
        assertEquals("NOT_ALLOWED", refusal(uri));
        Media.ROWS.get(1L).put("mime_type", "image/jpeg");
        if (Build.VERSION.SDK_INT >= 30) {
            Media.ROWS.get(1L).put("is_trashed", 1);
            assertEquals("GONE", refusal(uri));
            Media.ROWS.get(1L).remove("is_trashed");
        }
        assertTrue(Media.target.delete());
        assertEquals("the file went, the row stayed", "GONE", refusal(uri));
        Media.ROWS.clear();
        assertEquals("GONE", refusal(uri));
    }

    private String refusal(Uri uri) {
        return assertThrows(DeviceException.class, () -> Gallery.view(context.getContentResolver(), uri)).code;
    }

    @Test
    @Config(sdk = 28)
    public void anOldPhoneSavesAlsoWhenItDoesNotTellTheAddress() throws Exception {
        ShadowEnvironment.setExternalStorageState(Environment.MEDIA_MOUNTED);
        Gallery.Saved saved = save("baseline.jpg");
        assertEquals("Pictures/Pinfold", saved.folder());
        assertNull(saved.uri());
        assertTrue(new File(Environment.getExternalStoragePublicDirectory(saved.folder()), saved.name()).isFile());
    }

    @Test
    public void leavesNoRowWhenTheStorageIsFull() {
        Media.target = new File("/dev/full");
        assertEquals("STORAGE_FULL", assertThrows(DeviceException.class, () -> save("baseline.jpg")).code);
        assertTrue(Media.ROWS.isEmpty());
    }

    @Test
    public void leavesNoRowWhenPublishingFails() {
        Media.refusesUpdate = true;
        assertEquals("IO", assertThrows(DeviceException.class, () -> save("baseline.jpg")).code);
        assertTrue(Media.ROWS.isEmpty());
    }

    private File text(String text) throws IOException {
        return Files.writeString(tmp.newFile().toPath(), text).toFile();
    }

    @Test
    public void anExportIsOnlyDoneWhenAllOfItIsWritten() throws Exception {
        Uri uri = context.getContentResolver().insert(Uri.parse("content://media/x"), pending());
        Documents.write(context.getContentResolver(), uri, text("Käse"));
        assertEquals("Käse", new String(Files.readAllBytes(Media.target.toPath()), StandardCharsets.UTF_8));
        Media.target = new File("/dev/full");
        IOException e = assertThrows(IOException.class, () -> Documents.write(context.getContentResolver(), uri, text("text")));
        assertEquals("STORAGE_FULL", DeviceException.codeOf(e));
    }

    private static ContentValues pending() {
        ContentValues v = new ContentValues();
        v.put("is_pending", 1);
        return v;
    }
}
