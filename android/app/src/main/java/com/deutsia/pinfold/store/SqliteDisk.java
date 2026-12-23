package com.deutsia.pinfold.store;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteException;
import android.database.sqlite.SQLiteFullException;
import android.database.sqlite.SQLiteStatement;
import android.os.Build;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

final class SqliteDisk implements KvStore.Disk {
    /** A cursor window holds 2 MB. Longer values are read in parts. */
    static final int PART = 256 * 1024;
    private static final long NEARLY_FULL = 512 * 1024;

    private final File file;

    SqliteDisk(File file) {
        this.file = file;
    }

    @Override
    public KvStore.Db open() {
        SQLiteDatabase db = openDatabase();
        try {
            // The WAL flag of Android would add reader connections, and these settings count per connection.
            pragma(db, "journal_mode=WAL");
            pragma(db, "synchronous=FULL");
            pragma(db, "secure_delete=ON");
            if (!"2".equals(pragma(db, "synchronous")) || !"1".equals(pragma(db, "secure_delete"))) {
                throw new SQLiteException("settings refused");
            }
            db.execSQL("CREATE TABLE IF NOT EXISTS kv(ns TEXT, k TEXT, v TEXT, PRIMARY KEY(ns,k)) WITHOUT ROWID");
            return new Connection(db);
        } catch (RuntimeException e) {
            db.close();
            throw e;
        }
    }

    private SQLiteDatabase openDatabase() {
        if (Build.VERSION.SDK_INT >= 28) {
            return SQLiteDatabase.openDatabase(file, new SQLiteDatabase.OpenParams.Builder()
                .addOpenFlags(SQLiteDatabase.CREATE_IF_NECESSARY)
                .setSynchronousMode(SQLiteDatabase.SYNC_MODE_FULL)
                .setErrorHandler(SqliteDisk::keepDamagedFile)
                .build());
        }
        return SQLiteDatabase.openDatabase(
            file.getPath(), null, SQLiteDatabase.CREATE_IF_NECESSARY, SqliteDisk::keepDamagedFile);
    }

    /** Android's own handler deletes a damaged database. That would silently throw away every saved pin. */
    private static void keepDamagedFile(SQLiteDatabase db) {}

    @Override
    public boolean isFull(RuntimeException e) {
        if (e instanceof SQLiteFullException) return true;
        File dir = file.getParentFile();
        // SQLite reports a full disk as an I/O or open error when it cannot grow its side files.
        return e instanceof SQLiteException && dir != null && dir.isDirectory() && dir.getUsableSpace() < NEARLY_FULL;
    }

    @Override
    public long bytes() {
        return file.length() + new File(file.getPath() + "-wal").length();
    }

    private static String pragma(SQLiteDatabase db, String text) {
        try (Cursor c = db.rawQuery("PRAGMA " + text, null)) {
            return c.moveToFirst() ? c.getString(0) : null;
        }
    }

    static final class Connection implements KvStore.Db {
        final SQLiteDatabase db;

        Connection(SQLiteDatabase db) {
            this.db = db;
        }

        @Override
        public List<KvStore.Row> read(String ns, String after, int limit) {
            List<KvStore.Row> rows = new ArrayList<>();
            String sql = "SELECT k, CASE WHEN length(CAST(v AS BLOB)) <= " + PART + " THEN v END FROM kv WHERE ns=?"
                + (after == null ? "" : " AND k>?") + " ORDER BY k LIMIT " + limit;
            String[] args = after == null ? new String[] {ns} : new String[] {ns, after};
            try (Cursor c = db.rawQuery(sql, args)) {
                while (c.moveToNext()) {
                    String k = c.getString(0);
                    rows.add(new KvStore.Row(k, c.isNull(1) ? readParts(ns, k) : c.getString(1)));
                }
            }
            return rows;
        }

        private String readParts(String ns, String k) {
            ByteArrayOutputStream all = new ByteArrayOutputStream(4 * PART);
            while (true) {
                String sql = "SELECT substr(CAST(v AS BLOB), " + (all.size() + 1) + ", " + PART + ") FROM kv WHERE ns=? AND k=?";
                try (Cursor c = db.rawQuery(sql, new String[] {ns, k})) {
                    if (!c.moveToFirst()) throw new SQLiteException("row is gone");
                    byte[] part = c.getBlob(0);
                    if (part != null) all.write(part, 0, part.length);
                    if (part == null || part.length < PART) return new String(all.toByteArray(), StandardCharsets.UTF_8);
                }
            }
        }

        @Override
        public String get(String ns, String k) {
            try (Cursor c = db.rawQuery("SELECT 1 FROM kv WHERE ns=? AND k=?", new String[] {ns, k})) {
                if (!c.moveToFirst()) return null;
            }
            return readParts(ns, k);
        }

        @Override
        public boolean isEmpty(String ns) {
            try (Cursor c = db.rawQuery("SELECT 1 FROM kv WHERE ns=? LIMIT 1", new String[] {ns})) {
                return !c.moveToFirst();
            }
        }

        @Override
        public void begin() {
            db.beginTransactionNonExclusive();
        }

        @Override
        public void put(String ns, String k, String v) {
            run("INSERT OR REPLACE INTO kv(ns,k,v) VALUES(?,?,?)", ns, k, v);
        }

        @Override
        public void delete(String ns, String k) {
            run("DELETE FROM kv WHERE ns=? AND k=?", ns, k);
        }

        @Override
        public void deleteAll(String ns) {
            run("DELETE FROM kv WHERE ns=?", ns);
        }

        private void run(String sql, String... args) {
            try (SQLiteStatement s = db.compileStatement(sql)) {
                s.bindAllArgsAsStrings(args);
                s.executeUpdateDelete();
            }
        }

        @Override
        public void commit() {
            db.setTransactionSuccessful();
            db.endTransaction();
        }

        @Override
        public void dropLeftovers() {
            pragma(db, "wal_checkpoint(TRUNCATE)");
        }

        @Override
        public void close() {
            try {
                if (db.inTransaction()) db.endTransaction();
            } finally {
                db.close();
            }
        }
    }
}
