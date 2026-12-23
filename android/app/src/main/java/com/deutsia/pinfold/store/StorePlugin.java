package com.deutsia.pinfold.store;

import android.content.Context;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "Store")
public class StorePlugin extends Plugin {
    /** One thread and one store for the process, so calls keep their order even when the activity is recreated. */
    private static final ExecutorService THREAD = Executors.newSingleThreadExecutor(r -> new Thread(r, "store"));
    private static KvStore store;

    private interface Work {
        JSObject run(KvStore store) throws KvStore.StoreException;
    }

    @PluginMethod
    public void read(PluginCall call) {
        run(call, store -> {
            JSONObject o = call.getData();
            Object after = o.opt("after");
            Object limit = o.opt("limit");
            JSArray rows = new JSArray();
            for (KvStore.Row row : store.read(
                text(o.opt("ns")),
                after == null || after == JSONObject.NULL ? null : text(after),
                limit instanceof Number n ? n.intValue() : 500)) {
                rows.put(new JSObject().put("k", row.k()).put("v", row.v()));
            }
            return new JSObject().put("rows", (Object) rows);
        });
    }

    @PluginMethod
    public void write(PluginCall call) {
        run(call, store -> {
            store.write(parseOps(call.getData().opt("ops")));
            return null;
        });
    }

    @PluginMethod
    public void clear(PluginCall call) {
        run(call, store -> {
            List<String> namespaces = new ArrayList<>();
            JSONArray list = array(call.getData().opt("ns"));
            for (int i = 0; i < list.length(); i++) namespaces.add(text(list.opt(i)));
            store.clear(namespaces);
            return null;
        });
    }

    @PluginMethod
    public void size(PluginCall call) {
        run(call, store -> new JSObject().put("bytes", store.size()));
    }

    static List<KvStore.Op> parseOps(Object ops) throws KvStore.StoreException {
        JSONArray list = array(ops);
        List<KvStore.Op> parsed = new ArrayList<>(list.length());
        for (int i = 0; i < list.length(); i++) {
            JSONObject op = list.optJSONObject(i);
            // A missing v is a caller's mistake (undefined is dropped on the way here). It must not delete the row.
            if (op == null || !op.has("v")) throw new KvStore.StoreException(KvStore.ERROR);
            parsed.add(new KvStore.Op(text(op.opt("ns")), text(op.opt("k")), op.isNull("v") ? null : text(op.opt("v"))));
        }
        return parsed;
    }

    private static JSONArray array(Object value) throws KvStore.StoreException {
        if (value instanceof JSONArray a) return a;
        throw new KvStore.StoreException(KvStore.ERROR);
    }

    private static String text(Object value) throws KvStore.StoreException {
        if (value instanceof String s) return s;
        throw new KvStore.StoreException(KvStore.ERROR);
    }

    private void run(PluginCall call, Work work) {
        Context context = getContext().getApplicationContext();
        THREAD.execute(() -> {
            JSObject result;
            try {
                if (store == null) store = new KvStore(new SqliteDisk(new File(context.getNoBackupFilesDir(), "pinfold.db")));
                result = work.run(store);
            } catch (KvStore.StoreException e) {
                call.reject(e.code, e.code);
                return;
            } catch (RuntimeException | OutOfMemoryError e) {
                call.reject(KvStore.ERROR, KvStore.ERROR);
                return;
            }
            if (result == null) call.resolve();
            else call.resolve(result);
        });
    }
}
