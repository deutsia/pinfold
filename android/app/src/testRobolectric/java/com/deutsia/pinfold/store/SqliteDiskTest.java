package com.deutsia.pinfold.store;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;

import com.deutsia.pinfold.store.KvStore.Op;
import com.deutsia.pinfold.store.KvStore.Row;
import com.deutsia.pinfold.store.KvStore.StoreException;

import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.SQLiteMode;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

/** The real SQLite with Android's own database classes. */
@RunWith(RobolectricTestRunner.class)
@SQLiteMode(SQLiteMode.Mode.NATIVE)
@Config(sdk = {26, 28, 33, 36}, application = android.app.Application.class)
public class SqliteDiskTest {
    @Rule
    public final TemporaryFolder tmp = new TemporaryFolder();

    private File file;
    private KvStore store;
    private Consumer<SQLiteDatabase> onOpen = db -> {};

    @Before
    public void open() {
        file = new File(tmp.getRoot(), "pinfold.db");
        store = newStore();
    }

    private KvStore newStore() {
        SqliteDisk disk = new SqliteDisk(file);
        return new KvStore(new KvStore.Disk() {
            public KvStore.Db open() {
                KvStore.Db db = disk.open();
                onOpen.accept(((SqliteDisk.Connection) db).db);
                return db;
            }

            public boolean isFull(RuntimeException e) {
                return disk.isFull(e);
            }

            public long bytes() {
                return disk.bytes();
            }
        });
    }

    private static String ask(SQLiteDatabase db, String sql) {
        try (Cursor c = db.rawQuery(sql, null)) {
            return c.moveToFirst() ? c.getString(0) : null;
        }
    }

    private static Op put(String k, String v) {
        return new Op("pin", k, v);
    }

    private static String codeOf(org.junit.function.ThrowingRunnable r) {
        return assertThrows(StoreException.class, r).code;
    }

    @Test
    public void theConnectionThatWritesHasTheSettings() throws Exception {
        SQLiteDatabase[] opened = new SQLiteDatabase[1];
        onOpen = db -> opened[0] = db;
        store.write(List.of(put("a", "1")));
        SQLiteDatabase db = opened[0];
        db.beginTransactionNonExclusive();
        assertEquals("wal", ask(db, "PRAGMA journal_mode"));
        assertEquals("2", ask(db, "PRAGMA synchronous"));
        assertEquals("1", ask(db, "PRAGMA secure_delete"));
        db.endTransaction();
    }

    @Test
    public void fiveThousandRowsSurviveAReopen() throws Exception {
        String filler = "ä".repeat(1500);
        List<Op> ops = new ArrayList<>();
        for (int i = 0; i < 5000; i++) ops.add(put(String.format("%05d", i), "{\"i\":" + i + ",\"t\":\"" + filler + "\"}"));
        store.write(ops);

        KvStore reopened = newStore();
        List<Row> paged = new ArrayList<>();
        List<Row> page;
        do {
            page = reopened.read("pin", paged.isEmpty() ? null : paged.get(paged.size() - 1).k(), 500);
            paged.addAll(page);
        } while (page.size() == 500);
        assertEquals(5000, paged.size());
        for (int i = 0; i < 5000; i++) {
            assertEquals(ops.get(i).k(), paged.get(i).k());
            assertEquals(ops.get(i).v(), paged.get(i).v());
        }
        assertEquals(paged, reopened.read("pin", null, 5000));
        assertTrue(reopened.size() > 5000L * 3000);
    }

    @Test
    public void valuesLargerThanACursorWindowComeBackWhole() throws Exception {
        StringBuilder large = new StringBuilder("x");
        while (large.length() < 3_000_000) large.append("a\u00e4\u20ac\ud83c\udf39");
        String exact = "y".repeat(SqliteDisk.PART);
        store.write(List.of(put("a", "small"), put("b", large.toString()), put("c", exact), put("d", exact + "z"), put("e", "")));
        assertEquals(
            List.of(new Row("a", "small"), new Row("b", large.toString()), new Row("c", exact), new Row("d", exact + "z"), new Row("e", "")),
            store.read("pin", null, 500));
    }

    @Test
    public void aFullDatabaseIsReportedAndNothingChanges() throws Exception {
        store.write(List.of(put("old", "1")));
        onOpen = db -> ask(db, "PRAGMA max_page_count=20");
        KvStore small = newStore();
        List<Op> ops = new ArrayList<>(List.of(put("old", null)));
        for (int i = 0; i < 200; i++) ops.add(put("k" + i, "v".repeat(2000)));
        assertEquals("STORAGE_FULL", codeOf(() -> small.write(ops)));
        assertEquals(List.of(new Row("old", "1")), small.read("pin", null, 500));
        small.write(List.of(put("next", "2")));
        assertEquals(2, newStore().read("pin", null, 500).size());
    }

    /** A constraint that is checked at COMMIT makes SQLite refuse it and keep the transaction open. */
    @Test
    public void aRefusedCommitChangesNothing() throws Exception {
        onOpen = db -> {
            db.setForeignKeyConstraintsEnabled(true);
            ask(db, "PRAGMA synchronous=FULL");
            db.execSQL("CREATE TABLE IF NOT EXISTS p(id INTEGER PRIMARY KEY)");
            db.execSQL("CREATE TABLE IF NOT EXISTS c(id INTEGER REFERENCES p DEFERRABLE INITIALLY DEFERRED)");
            db.execSQL("CREATE TRIGGER IF NOT EXISTS t AFTER INSERT ON kv WHEN new.k='poison' BEGIN INSERT INTO c VALUES(1); END");
        };
        store.write(List.of(put("old", "1")));
        assertEquals("STORAGE_ERROR", codeOf(() -> store.write(List.of(put("new", "2"), put("poison", "3"), put("old", null)))));
        assertEquals(List.of(new Row("old", "1")), store.read("pin", null, 500));
        store.write(List.of(put("new", "2")));
        assertEquals(List.of(new Row("new", "2"), new Row("old", "1")), newStore().read("pin", null, 500));
    }

    @Test
    public void aDamagedFileIsReportedAndNotDeleted() throws Exception {
        store.write(List.of(put("a", "1")));
        store = null;
        new File(file.getPath() + "-wal").delete();
        new File(file.getPath() + "-shm").delete();
        byte[] garbage = "this is not a database, but somebody may still rescue it".repeat(200).getBytes(StandardCharsets.UTF_8);
        Files.write(file.toPath(), garbage);
        KvStore damaged = newStore();
        assertEquals("STORAGE_ERROR", codeOf(() -> damaged.read("pin", null, 500)));
        assertEquals("STORAGE_ERROR", codeOf(() -> damaged.write(List.of(put("b", "2")))));
        assertArrayEquals(garbage, Files.readAllBytes(file.toPath()));
    }

    @Test
    public void deletedTextIsGoneFromTheFiles() throws Exception {
        store.write(List.of(put("a", "FINDME-1"), new Op("history", "h", "FINDME-2"), put("keep", "KEPT")));
        assertTrue(raw().contains("FINDME-1"));
        store.write(List.of(put("a", null)));
        store.clear(List.of("history"));
        assertFalse(raw().contains("FINDME"));
        assertTrue(raw().contains("KEPT"));
    }

    private String raw() throws Exception {
        StringBuilder all = new StringBuilder();
        for (File f : tmp.getRoot().listFiles()) all.append(new String(Files.readAllBytes(f.toPath()), StandardCharsets.ISO_8859_1));
        return all.toString();
    }
}
