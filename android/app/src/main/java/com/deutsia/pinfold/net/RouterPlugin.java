package com.deutsia.pinfold.net;

import android.webkit.CookieManager;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

@CapacitorPlugin(name = "Router")
public class RouterPlugin extends Plugin {
    private interface Job {
        JSObject run() throws RouteException, JSONException;
    }

    private final ExecutorService requests = Executors.newFixedThreadPool(12);
    /** Route and cache changes, in the order they were asked for. */
    private final ExecutorService changes = Executors.newSingleThreadExecutor();
    /** When too much is waiting, the oldest is dropped: it has scrolled away. */
    private final ExecutorService prefetches =
        new ThreadPoolExecutor(2, 2, 0, TimeUnit.SECONDS, new LinkedBlockingQueue<>(8), new ThreadPoolExecutor.DiscardOldestPolicy());
    /** One for the whole library, the other for what is saved meanwhile. */
    private final ExecutorService keeping = Executors.newFixedThreadPool(2);
    private final Consumer<String> tellPage = this::tellPage;
    private final Runnable tellPicture = () -> notifyListeners("picture", new JSObject());
    private RouterCore core;

    @Override
    public void load() {
        core = Router.get(getContext()).core();
        core.onChange(tellPage);
        core.onPicture(tellPicture);
        // Versions up to 0.1.0 let Pinterest's cookies into the WebView's store.
        CookieManager.getInstance().removeAllCookies(null);
        CookieManager.getInstance().flush();
    }

    @Override
    protected void handleOnDestroy() {
        core.offChange(tellPage);
        core.offPicture(tellPicture);
        requests.shutdown();
        changes.shutdown();
        prefetches.shutdownNow();
        keeping.shutdownNow();
    }

    private void tellPage(String state) {
        try {
            notifyListeners("route", new JSObject(state));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private static void answer(PluginCall call, Job job) {
        try {
            JSObject result = job.run();
            if (result == null) call.resolve();
            else call.resolve(result);
        } catch (RouteException e) {
            call.reject(e.code, e.code);
        } catch (JSONException | RuntimeException e) {
            call.reject("IO", "IO");
        } catch (OutOfMemoryError e) {
            // Of one large answer, which is free again by now. The app goes on without it.
            call.reject("TOO_LARGE", "TOO_LARGE");
        }
    }

    @PluginMethod
    public void getRoute(PluginCall call) {
        changes.execute(() -> answer(call, () -> new JSObject(core.stateJson())));
    }

    @PluginMethod
    public void setRoute(PluginCall call) {
        boolean confirmed = confirmed(call);
        changes.execute(() -> answer(call, () -> new JSObject(core.setRoute(call.getObject("config"), confirmed))));
    }

    private static boolean confirmed(PluginCall call) {
        return Boolean.TRUE.equals(call.getBoolean("confirmed", false));
    }

    @PluginMethod
    public void block(PluginCall call) {
        changes.execute(() -> answer(call, () -> new JSObject(core.block(call.getString("reason")))));
    }

    @PluginMethod
    public void testRoute(PluginCall call) {
        String id = call.getString("id", "test");
        Flight flight = core.begin(id);
        requests.execute(() -> answer(call, () -> {
            RouterCore.TestResult r = core.test(id, flight, call.getObject("config"), confirmed(call));
            return new JSObject().put("ok", r.code == null).put("code", orNull(r.code)).put("ms", r.ms).put("images", orNull(r.images));
        }));
    }

    @PluginMethod
    public void request(PluginCall call) {
        String id = call.getString("id");
        if (id == null) {
            call.reject("NOT_ALLOWED", "NOT_ALLOWED");
            return;
        }
        Flight flight = core.begin(id);
        requests.execute(() -> answer(call, () -> {
            RouterCore.Reply r = core.run(id, flight, call.getString("kind"), call.getString("url"), call.getString("body"));
            return new JSObject().put("status", r.status).put("contentType", r.contentType).put("body", r.body)
                .put("location", orNull(r.location)).put("epoch", r.epoch);
        }));
    }

    /** JSObject.put drops a key whose value is a plain null. */
    private static Object orNull(String value) {
        return value == null ? JSObject.NULL : value;
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        String id = call.getString("id");
        if (id != null) core.cancel(id);
        call.resolve();
    }

    @PluginMethod
    public void prefetch(PluginCall call) {
        prefetches.execute(core.prefetch(urls(call)));
        call.resolve();
    }

    private static List<String> urls(PluginCall call) {
        JSArray given = call.getArray("urls", new JSArray());
        List<String> urls = new ArrayList<>();
        for (int i = 0; i < given.length(); i++) urls.add(given.optString(i));
        return urls;
    }

    @PluginMethod
    public void keep(PluginCall call) {
        List<String> urls = urls(call);
        boolean all = Boolean.TRUE.equals(call.getBoolean("all", false));
        keeping.execute(core.keeping(urls, all));
        call.resolve();
    }

    @PluginMethod
    public void renew(PluginCall call) {
        requests.execute(() -> answer(call, () -> new JSObject().put("changed", core.renew(call.getString("url")))));
    }

    @PluginMethod
    public void cacheInfo(PluginCall call) {
        changes.execute(() -> answer(call, () -> new JSObject().put("bytes", core.cacheBytes()).put("maxBytes", core.cacheMax())));
    }

    @PluginMethod
    public void setCache(PluginCall call) {
        // Any whole number that fits comes over the bridge as Integer or Long, others as Double.
        Object max = call.getData().opt("maxBytes");
        Long maxBytes = max instanceof Number ? (Long) ((Number) max).longValue() : null;
        Boolean clearOnStart = call.getBoolean("clearOnStart");
        changes.execute(() -> answer(call, () -> {
            core.setCache(maxBytes, clearOnStart);
            return null;
        }));
    }

    @PluginMethod
    public void clearCache(PluginCall call) {
        changes.execute(() -> answer(call, () -> {
            core.clearCache();
            return null;
        }));
    }
}
