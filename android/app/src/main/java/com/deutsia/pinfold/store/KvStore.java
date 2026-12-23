package com.deutsia.pinfold.store;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/** Rules of the key-value store, free of Android classes. Not thread safe: use it from one thread. */
final class KvStore {
    static final String FULL = "STORAGE_FULL";
    static final String ERROR = "STORAGE_ERROR";
    static final Set<String> NAMESPACES =
        Set.of("pin", "collection", "follow", "hidden", "recent", "history", "feed", "setting", "meta");

    record Row(String k, String v) {}

    /** v == null deletes. */
    record Op(String ns, String k, String v) {}

    static final class StoreException extends Exception {
        final String code;

        StoreException(String code) {
            super(code);
            this.code = code;
        }
    }

    /** One open database. Every method may throw a RuntimeException. */
    interface Db {
        List<Row> read(String ns, String after, int limit);

        String get(String ns, String k);

        boolean isEmpty(String ns);

        void begin();

        void put(String ns, String k, String v);

        void delete(String ns, String k);

        void deleteAll(String ns);

        /** Returns only when the transaction is on disk. */
        void commit();

        /** Overwrites what deleted rows left in the write-ahead log. */
        void dropLeftovers();

        /** Undoes an open transaction. */
        void close();
    }

    interface Disk {
        Db open();

        boolean isFull(RuntimeException e);

        long bytes();
    }

    private interface Change {
        void run(Db db);
    }

    private interface Check {
        boolean holds(Db db);
    }

    private final Disk disk;
    private Db db;

    KvStore(Disk disk) {
        this.disk = disk;
    }

    List<Row> read(String ns, String after, int limit) throws StoreException {
        if (!NAMESPACES.contains(ns)) throw new StoreException(ERROR);
        if (limit <= 0) return List.of();
        try {
            return open().read(ns, after, limit);
        } catch (RuntimeException e) {
            throw failed(e);
        }
    }

    void write(List<Op> ops) throws StoreException {
        Map<List<String>, String> outcome = new HashMap<>();
        boolean deletes = false;
        for (Op op : ops) {
            if (!NAMESPACES.contains(op.ns) || op.k == null) throw new StoreException(ERROR);
            outcome.put(List.of(op.ns, op.k), op.v);
            deletes |= op.v == null;
        }
        if (ops.isEmpty()) return;
        change(
            db -> {
                for (Op op : ops) {
                    if (op.v == null) db.delete(op.ns, op.k);
                    else db.put(op.ns, op.k, op.v);
                }
            },
            db -> outcome.entrySet().stream()
                .allMatch(e -> Objects.equals(db.get(e.getKey().get(0), e.getKey().get(1)), e.getValue())),
            deletes);
    }

    void clear(List<String> namespaces) throws StoreException {
        if (!NAMESPACES.containsAll(namespaces)) throw new StoreException(ERROR);
        if (namespaces.isEmpty()) return;
        change(db -> namespaces.forEach(db::deleteAll), db -> namespaces.stream().allMatch(db::isEmpty), true);
    }

    long size() throws StoreException {
        try {
            open();
            return disk.bytes();
        } catch (RuntimeException e) {
            throw failed(e);
        }
    }

    private void change(Change change, Check landed, boolean deletes) throws StoreException {
        boolean committing = false;
        boolean settled = false;
        try {
            Db open = open();
            open.begin();
            change.run(open);
            committing = true;
            open.commit();
            settled = true;
        } catch (RuntimeException e) {
            StoreException failure = failed(e);
            // An error while committing leaves open whether the change reached the disk. Only the reopened file can tell.
            settled = true;
            if (!committing || !holdsAfterReopen(landed)) throw failure;
        } finally {
            // Out of memory, for example: never leave a transaction open for the next call.
            if (!settled) discard();
        }
        if (deletes) {
            try {
                open().dropLeftovers();
            } catch (RuntimeException e) {
                // The change itself is committed, so this must not be reported as a failed write.
                discard();
            }
        }
    }

    private boolean holdsAfterReopen(Check check) {
        try {
            return check.holds(open());
        } catch (RuntimeException e) {
            discard();
            return false;
        }
    }

    private Db open() {
        if (db == null) db = disk.open();
        return db;
    }

    private StoreException failed(RuntimeException e) {
        boolean full = disk.isFull(e);
        discard();
        return new StoreException(full ? FULL : ERROR);
    }

    /** After an error the connection may still hold a half-done transaction. The next call opens a clean one. */
    private void discard() {
        Db old = db;
        db = null;
        if (old == null) return;
        try {
            old.close();
        } catch (RuntimeException e) {
            // Nothing more can be done with it.
        }
    }
}
