package com.deutsia.pinfold.store;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import com.deutsia.pinfold.store.KvStore.Op;
import com.deutsia.pinfold.store.KvStore.Row;
import com.deutsia.pinfold.store.KvStore.StoreException;

import org.json.JSONArray;
import org.junit.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

public class KvStoreTest {
    /** Behaves like a transactional file: a change counts only after commit, and closing drops the rest. */
    private static final class MemoryDisk implements KvStore.Disk {
        final Map<String, String> file = new TreeMap<>();
        int opens;
        String failAt = "";
        RuntimeException failWith = new IllegalStateException("disk");
        boolean landsAnyway;

        void step(String name) {
            if (name.equals(failAt)) {
                failAt = "";
                throw failWith;
            }
        }

        @Override
        public KvStore.Db open() {
            opens++;
            step("open");
            return new KvStore.Db() {
                Map<String, String> pending;

                Map<String, String> view() {
                    return pending != null ? pending : file;
                }

                public List<Row> read(String ns, String after, int limit) {
                    step("read");
                    List<Row> rows = new ArrayList<>();
                    view().forEach((key, v) -> {
                        String k = key.substring(ns.length() + 1 <= key.length() && key.startsWith(ns + "/") ? ns.length() + 1 : 0);
                        if (key.startsWith(ns + "/") && (after == null || k.compareTo(after) > 0) && rows.size() < limit) {
                            rows.add(new Row(k, v));
                        }
                    });
                    return rows;
                }

                public String get(String ns, String k) {
                    step("get");
                    return view().get(ns + "/" + k);
                }

                public boolean isEmpty(String ns) {
                    return view().keySet().stream().noneMatch(k -> k.startsWith(ns + "/"));
                }

                public void begin() {
                    if (pending != null) throw new IllegalStateException("transaction within a transaction");
                    step("begin");
                    pending = new TreeMap<>(file);
                }

                public void put(String ns, String k, String v) {
                    step("put " + k);
                    pending.put(ns + "/" + k, v);
                }

                public void delete(String ns, String k) {
                    step("delete " + k);
                    pending.remove(ns + "/" + k);
                }

                public void deleteAll(String ns) {
                    step("deleteAll " + ns);
                    pending.keySet().removeIf(k -> k.startsWith(ns + "/"));
                }

                public void commit() {
                    if (landsAnyway) save();
                    step("commit");
                    save();
                    pending = null;
                }

                void save() {
                    file.clear();
                    file.putAll(pending);
                }

                public void dropLeftovers() {
                    step("dropLeftovers");
                }

                public void close() {
                    pending = null;
                    step("close");
                }
            };
        }

        @Override
        public boolean isFull(RuntimeException e) {
            return "full".equals(e.getMessage());
        }

        @Override
        public long bytes() {
            return 7;
        }
    }

    private final MemoryDisk disk = new MemoryDisk();
    private final KvStore store = new KvStore(disk);

    private static Op put(String k, String v) {
        return new Op("pin", k, v);
    }

    private String codeOf(org.junit.function.ThrowingRunnable r) {
        return assertThrows(StoreException.class, r).code;
    }

    @Test
    public void writesReadsAndDeletes() throws Exception {
        store.write(List.of(put("a", "1"), put("b", "2"), new Op("meta", "a", "3")));
        assertEquals(List.of(new Row("a", "1"), new Row("b", "2")), store.read("pin", null, 500));
        assertEquals(List.of(new Row("b", "2")), store.read("pin", "a", 500));
        assertEquals(List.of(new Row("a", "1")), store.read("pin", null, 1));
        assertEquals(List.of(), store.read("pin", null, 0));
        store.write(List.of(put("a", null), put("missing", null)));
        assertEquals(List.of(new Row("b", "2")), store.read("pin", null, 500));
        store.clear(List.of("pin"));
        assertEquals(List.of(), store.read("pin", null, 500));
        assertEquals(1, store.read("meta", null, 500).size());
    }

    @Test
    public void aFailureInTheMiddleChangesNothingAndTheNextWriteWorks() throws Exception {
        store.write(List.of(put("old", "1")));
        for (String step : List.of("begin", "put new", "delete old", "commit")) {
            disk.failAt = step;
            assertEquals(step, "STORAGE_ERROR", codeOf(() -> store.write(List.of(put("new", "2"), put("old", null)))));
            assertEquals(step, List.of(new Row("old", "1")), store.read("pin", null, 500));
        }
        store.write(List.of(put("new", "2")));
        assertEquals(2, store.read("pin", null, 500).size());
    }

    @Test
    public void aFailedCommitIsDecidedByWhatIsInTheFile() throws Exception {
        disk.landsAnyway = true;
        disk.failAt = "commit";
        store.write(List.of(put("a", "1"), put("a", "2"), put("b", null)));
        assertEquals(List.of(new Row("a", "2")), store.read("pin", null, 500));

        disk.landsAnyway = false;
        disk.failAt = "commit";
        assertEquals("STORAGE_ERROR", codeOf(() -> store.clear(List.of("pin"))));
        assertEquals(1, store.read("pin", null, 500).size());
    }

    @Test
    public void aFullDiskHasItsOwnCode() {
        disk.failWith = new IllegalStateException("full");
        for (String step : List.of("open", "put a", "commit")) {
            disk.failAt = step;
            assertEquals(step, "STORAGE_FULL", codeOf(() -> store.write(List.of(put("a", "1")))));
        }
    }

    @Test
    public void runningOutOfMemoryLeavesNoOpenTransaction() throws Exception {
        List<Op> broken = new java.util.AbstractList<>() {
            int reads;

            public Op get(int i) {
                if (reads++ > 1) throw new OutOfMemoryError();
                return put("k" + i, "1");
            }

            public int size() {
                return 2;
            }
        };
        assertThrows(OutOfMemoryError.class, () -> store.write(broken));
        store.write(List.of(put("a", "1")));
        assertEquals(List.of(new Row("a", "1")), store.read("pin", null, 500));
    }

    @Test
    public void cleaningUpAfterACommitCannotFailTheWrite() throws Exception {
        store.write(List.of(put("a", "1")));
        disk.failAt = "dropLeftovers";
        store.write(List.of(put("a", null)));
        assertEquals(List.of(), store.read("pin", null, 500));
    }

    @Test
    public void aFailedReadIsNotAnEmptyAnswer() throws Exception {
        store.write(List.of(put("a", "1")));
        disk.failAt = "read";
        assertEquals("STORAGE_ERROR", codeOf(() -> store.read("pin", null, 500)));
        assertEquals(1, store.read("pin", null, 500).size());
    }

    @Test
    public void refusesUnknownNamespacesBeforeTouchingTheFile() {
        assertEquals("STORAGE_ERROR", codeOf(() -> store.read("other", null, 1)));
        assertEquals("STORAGE_ERROR", codeOf(() -> store.write(List.of(put("a", "1"), new Op("other", "a", "1")))));
        assertEquals("STORAGE_ERROR", codeOf(() -> store.clear(List.of("pin", "other"))));
        assertEquals(0, disk.opens);
        assertTrue(disk.file.isEmpty());
    }

    @Test
    public void onlyAnExplicitNullDeletes() throws Exception {
        assertEquals(List.of(put("a", null), put("b", "x")),
            StorePlugin.parseOps(new JSONArray("[{'ns':'pin','k':'a','v':null},{'ns':'pin','k':'b','v':'x'}]")));
        for (String bad : List.of("[{'ns':'pin','k':'a'}]", "[{'ns':'pin','k':'a','v':5}]", "[{'ns':'pin','v':'x'}]", "['a']")) {
            assertEquals(bad, "STORAGE_ERROR", codeOf(() -> StorePlugin.parseOps(new JSONArray(bad))));
        }
        assertEquals("STORAGE_ERROR", codeOf(() -> StorePlugin.parseOps(null)));
    }
}
