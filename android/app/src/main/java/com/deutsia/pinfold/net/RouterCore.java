package com.deutsia.pinfold.net;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Consumer;

import okhttp3.Cache;
import okhttp3.Call;
import okhttp3.HttpUrl;
import okhttp3.Response;
import okhttp3.ResponseBody;
import okio.Buffer;
import okio.BufferedSource;
import okio.ForwardingSource;
import okio.Okio;

/** The router without Android. All of its requests block the calling thread. */
final class RouterCore {
    interface Prefs {
        /** Null when missing. May throw when the stored value is unreadable. */
        String get(String key);

        /** True once the value is on disk. */
        boolean put(String key, String value);
    }

    static final class Reply {
        final int status;
        final String contentType;
        final String body;
        final String location;
        final int epoch;

        Reply(int status, String contentType, String body, String location, int epoch) {
            this.status = status;
            this.contentType = contentType;
            this.body = body;
            this.location = location;
            this.epoch = epoch;
        }
    }

    static final class TestResult {
        final String code;
        final long ms;

        TestResult(String code, long ms) {
            this.code = code;
            this.ms = ms;
        }
    }

    static final long MAX_TEXT = 8L << 20;
    static final long MAX_IMAGE = 40L << 20;
    static final long MAX_VIDEO = 300L << 20;
    static final long DEFAULT_CACHE = 250L << 20;
    private static final int PREFETCH_MAX = 60;
    private static final String TEST_API = "https://www.pinterest.com/resource/AdvancedTypeaheadResource/get/"
        + "?source_url=%2F&data=%7B%22options%22%3A%7B%22term%22%3A%22flowers%22%2C%22pin_scope%22%3A%22pins%22%2C%22count%22%3A1%7D%7D";

    private final Env env;
    private final Prefs prefs;
    private final File imageDir;
    private final File tempDir;
    private final Set<Transport> tests = ConcurrentHashMap.newKeySet();
    private final Map<String, Flight> named = new ConcurrentHashMap<>();
    private volatile Transport current;
    private String blocked = "unset";
    /** Set once a route other than direct was in use, until direct is confirmed. */
    private boolean guarded;
    private int epoch = 1;
    private long cacheMax;
    private Cache cache;
    private Consumer<String> listener;

    RouterCore(Env env, Prefs prefs, File cacheDir) {
        this.env = env;
        this.prefs = prefs;
        this.imageDir = new File(cacheDir, "img");
        this.tempDir = new File(cacheDir, "tmp");
        deleteAll(tempDir);
        if (!"false".equals(read("clearOnStart"))) discardImages(cacheDir);
        cacheMax = storedCacheMax();
        openCache();
        load();
    }

    /** Out of the way at once, deleted in the background: this runs while the app starts. */
    private void discardImages(File cacheDir) {
        if (imageDir.exists() && !imageDir.renameTo(new File(cacheDir, "old-" + System.nanoTime()))) deleteAll(imageDir);
        // Also those of a start that was cut short.
        File[] old = cacheDir.listFiles((d, name) -> name.startsWith("old-"));
        if (old == null || old.length == 0) return;
        Thread t = new Thread(() -> {
            for (File f : old) deleteAll(f);
        }, "pinfold-cleanup");
        t.setPriority(Thread.MIN_PRIORITY);
        t.start();
    }

    private String read(String key) {
        try {
            return prefs.get(key);
        } catch (RuntimeException e) {
            return "";
        }
    }

    private long storedCacheMax() {
        String s = read("cacheMax");
        return s != null && s.matches("\\d{1,15}") ? Long.parseLong(s) : DEFAULT_CACHE;
    }

    private void load() {
        String text = read("route");
        if (text == null) return;
        blocked = "damaged";
        guarded = true;
        try {
            JSONObject o = new JSONObject(text);
            if (o.optInt("v") != 1) return;
            if (o.has("blocked")) {
                String reason = o.optString("blocked");
                if (!isReason(reason)) return;
                blocked = reason;
                guarded = o.optBoolean("guarded", true);
                return;
            }
            RouteConfig route = RouteConfig.parse(o.optJSONObject("config"));
            current = new Transport(route, epoch, env, cache);
            blocked = null;
            guarded = route.mode != RouteConfig.Mode.DIRECT;
        } catch (JSONException | RouteException e) {
            // Stays damaged.
        }
    }

    private static boolean isReason(String s) {
        return "unset".equals(s) || "damaged".equals(s) || "retired-instance".equals(s);
    }

    // Route

    synchronized void onChange(Consumer<String> l) {
        listener = l;
    }

    /** Does nothing when another listener has taken over. */
    synchronized void offChange(Consumer<String> l) {
        if (listener == l) listener = null;
    }

    synchronized String stateJson() {
        RouteConfig route = current == null ? null : current.route;
        boolean any = route != null;
        boolean full = any && route.mode != RouteConfig.Mode.INSTANCE;
        try {
            return new JSONObject()
                .put("config", any ? route.toJson() : JSONObject.NULL)
                .put("blocked", any ? JSONObject.NULL : blocked)
                .put("epoch", epoch)
                .put("caps", new JSONObject().put("search", any).put("browse", full).put("images", any).put("video", full))
                .toString();
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    synchronized String setRoute(JSONObject config, boolean confirmDirect) throws RouteException {
        RouteConfig route = RouteConfig.parse(config);
        boolean direct = route.mode == RouteConfig.Mode.DIRECT;
        if (direct && guarded && !confirmDirect) throw new RouteException("NEEDS_CONFIRM");
        store(new String[] {"config"}, route.toJson());
        guarded = !direct;
        return change(route, null);
    }

    synchronized String block(String reason) throws RouteException {
        if (!isReason(reason)) throw new RouteException("INVALID_ROUTE");
        boolean guard = guarded || !"unset".equals(reason);
        RouteException failed = null;
        try {
            store(new String[] {"blocked", "guarded"}, reason, guard);
        } catch (RouteException e) {
            failed = e;
        }
        // Blocking takes effect at once, even when it could not be stored.
        guarded = guard;
        String state = change(null, reason);
        if (failed != null) throw failed;
        return state;
    }

    private void store(String[] keys, Object... values) throws RouteException {
        try {
            JSONObject o = new JSONObject().put("v", 1);
            for (int i = 0; i < keys.length; i++) o.put(keys[i], values[i]);
            if (!prefs.put("route", o.toString())) throw new RouteException("IO");
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private String change(RouteConfig route, String reason) {
        Transport old = current;
        Transport next = route == null ? null : new Transport(route, epoch + 1, env, cache);
        epoch++;
        blocked = reason;
        current = next;
        if (old != null) old.close();
        for (Transport t : tests) t.close();
        String state = stateJson();
        if (listener != null) listener.accept(state);
        return state;
    }

    private Transport route() throws RouteException {
        Transport t = current;
        if (t == null) throw new RouteException("BLOCKED");
        return t;
    }

    TestResult test(JSONObject config) {
        long start = System.nanoTime();
        String code = null;
        Transport t = null;
        try {
            RouteConfig route = RouteConfig.parse(config);
            synchronized (this) {
                // A test of direct would already show the real address.
                if (route.mode == RouteConfig.Mode.DIRECT && guarded) throw new RouteException("NEEDS_CONFIRM");
                t = new Transport(route, 0, env, null);
                tests.add(t);
            }
            boolean instance = route.mode == RouteConfig.Mode.INSTANCE;
            Reply r = exchange(t, new Flight(), instance ? Kind.INSTANCE_SEARCH : Kind.API,
                HttpUrl.get(instance ? route.base + "/search.php?q=flowers" : TEST_API));
            // Bot checks and login pages also answer with 200.
            boolean known = instance ? r.body.contains("img-container") || r.body.contains("img-result")
                : r.body.contains("\"resource_response\"");
            if (r.status != 200 || !known) code = "BAD_CONTENT";
        } catch (RouteException e) {
            code = e.code;
        } finally {
            if (t != null) {
                tests.remove(t);
                t.close();
            }
        }
        return new TestResult(code, "INVALID_ROUTE".equals(code) ? 0 : (System.nanoTime() - start) / 1_000_000);
    }

    // Text

    /** Announces a request, so that it can be cancelled before a thread picks it up. */
    Flight begin(String id) {
        Flight f = new Flight();
        Flight old = named.put(id, f);
        if (old != null) old.cancel();
        return f;
    }

    void cancel(String id) {
        Flight f = named.get(id);
        if (f != null) f.cancel();
    }

    Reply request(String id, String kind, String url) throws RouteException {
        return run(id, begin(id), kind, url);
    }

    Reply run(String id, Flight flight, String kind, String url) throws RouteException {
        try {
            if (flight.isCancelled()) throw new RouteException("CANCELLED");
            Transport t = route();
            return exchange(t, flight, Kind.fromPage(kind), url == null ? null : HttpUrl.parse(url));
        } finally {
            named.remove(id, flight);
        }
    }

    private static Reply exchange(Transport t, Flight flight, Kind kind, HttpUrl url) throws RouteException {
        try (Response r = t.send(kind, url, flight)) {
            ResponseBody body = r.body();
            Buffer text = new Buffer();
            try (BufferedSource in = limited(body.source(), body.contentLength(), MAX_TEXT)) {
                in.readAll(text);
            }
            if (flight.isCancelled()) throw new RouteException("CANCELLED");
            okhttp3.MediaType type = body.contentType();
            java.nio.charset.Charset charset = type == null ? null : type.charset();
            String location = r.header("Location");
            HttpUrl target = kind == Kind.SHORT_LINK && location != null ? r.request().url().resolve(location) : null;
            return new Reply(r.code(), r.header("Content-Type", ""),
                text.readString(charset == null ? java.nio.charset.StandardCharsets.UTF_8 : charset),
                target == null ? null : target.toString(), t.epoch);
        } catch (IOException e) {
            throw t.explain(e, flight);
        }
    }

    private static BufferedSource limited(BufferedSource in, long length, long max) throws RouteException {
        if (length > max) throw new RouteException("TOO_LARGE");
        return Okio.buffer(new ForwardingSource(in) {
            private long total;

            @Override
            public long read(Buffer sink, long count) throws IOException {
                long n = super.read(sink, count);
                if (n > 0 && (total += n) > max) throw new RouteException("TOO_LARGE");
                return n;
            }
        });
    }

    // Pictures and files

    ImageReply openImage(String canonicalUrl) throws RouteException {
        Transport t = route();
        return openImage(t, new Flight(), canonicalUrl);
    }

    private static ImageReply openImage(Transport t, Flight flight, String canonicalUrl) throws RouteException {
        HttpUrl canonical = HostPolicy.image(canonicalUrl);
        if (canonical == null) throw new RouteException("NOT_ALLOWED");
        Response r = t.send(Kind.IMAGE, t.route.imageUrl(canonical), flight);
        boolean handedOver = false;
        try {
            if (r.code() != 200) return new ImageReply(r.code(), null, new ByteArrayInputStream(new byte[0]));
            BufferedSource in = limited(r.body().source(), r.body().contentLength(), MAX_IMAGE);
            MediaType type = checkedType(r, head(in));
            if (!type.isImage()) throw new RouteException("BAD_CONTENT");
            handedOver = true;
            return new ImageReply(200, type.mime, in.inputStream());
        } catch (IOException e) {
            throw t.explain(e, flight);
        } finally {
            if (!handedOver) r.close();
        }
    }

    private static byte[] head(BufferedSource in) throws IOException {
        in.request(MediaType.HEAD);
        BufferedSource peek = in.peek();
        return peek.readByteArray(Math.min(MediaType.HEAD, in.getBuffer().size()));
    }

    private static MediaType checkedType(Response r, byte[] head) throws RouteException {
        MediaType type = MediaType.of(head);
        if (type == null || !type.agreesWith(r.header("Content-Type"))) throw new RouteException("BAD_CONTENT");
        return type;
    }

    Fetched fetchToFile(String canonicalUrl, long maxBytes) throws RouteException {
        Transport t = route();
        HttpUrl url = HostPolicy.image(canonicalUrl);
        Kind kind = url == null ? Kind.VIDEO : Kind.IMAGE;
        url = url == null ? canonicalUrl == null ? null : HttpUrl.parse(canonicalUrl) : t.route.imageUrl(url);
        if (kind == Kind.VIDEO && (url == null || !url.host().equals("v1.pinimg.com"))) throw new RouteException("NOT_ALLOWED");
        Flight flight = new Flight();
        File file = null;
        boolean done = false;
        try (Response r = t.send(kind, url, flight)) {
            if (r.code() != 200) throw new RouteException("BAD_CONTENT");
            long max = Math.min(maxBytes, kind == Kind.IMAGE ? MAX_IMAGE : MAX_VIDEO);
            try (BufferedSource in = limited(r.body().source(), r.body().contentLength(), max)) {
                byte[] head = head(in);
                MediaType type = checkedType(r, head);
                if (type.isImage() != (kind == Kind.IMAGE)) throw new RouteException("BAD_CONTENT");
                if (!tempDir.isDirectory() && !tempDir.mkdirs()) throw new RouteException("IO");
                file = File.createTempFile("get", "." + type.ext, tempDir);
                try (OutputStream out = new FileOutputStream(file)) {
                    copy(in, out);
                }
                if (flight.isCancelled()) throw new RouteException("CANCELLED");
                done = true;
                return new Fetched(head, file, type.mime, type.ext);
            }
        } catch (IOException e) {
            throw t.explain(e, flight);
        } finally {
            if (!done && file != null) file.delete();
        }
    }

    private static void copy(BufferedSource in, OutputStream out) throws IOException {
        byte[] b = new byte[32 << 10];
        for (int n; (n = in.read(b)) != -1; ) out.write(b, 0, n);
    }

    Call.Factory mediaCalls() throws RouteException {
        Transport t = route();
        if (t.route.mode == RouteConfig.Mode.INSTANCE) throw new RouteException("NOT_ON_ROUTE");
        return t.player();
    }

    /** Failures are ignored: the picture is simply loaded later. */
    void prefetch(List<String> urls) {
        Transport t = current;
        if (t == null || cacheMax() == 0) return;
        for (String url : urls.subList(0, Math.min(urls.size(), PREFETCH_MAX))) {
            // The route in use when this was asked for; a change ends it.
            if (t != current) return;
            try (ImageReply r = openImage(t, new Flight(), url)) {
                byte[] b = new byte[32 << 10];
                while (r.body.read(b) != -1) {
                    // Reading to the end is what stores it.
                }
            } catch (IOException e) {
                // See above.
            }
        }
    }

    // Cache

    synchronized long cacheMax() {
        return cacheMax;
    }

    synchronized long cacheBytes() {
        try {
            return cache == null ? 0 : cache.size();
        } catch (IOException | IllegalStateException e) {
            return 0;
        }
    }

    synchronized void setCache(Long maxBytes, Boolean clearOnStart) throws RouteException {
        if (maxBytes != null && maxBytes < 0) throw new RouteException("IO");
        if (clearOnStart != null && !prefs.put("clearOnStart", clearOnStart.toString())) throw new RouteException("IO");
        if (maxBytes == null || maxBytes == cacheMax) return;
        if (!prefs.put("cacheMax", maxBytes.toString())) throw new RouteException("IO");
        cacheMax = maxBytes;
        closeCache();
        if (maxBytes == 0) deleteAll(imageDir);
        openCache();
        if (current != null) current.setCache(cache);
    }

    synchronized void clearCache() throws RouteException {
        if (cache == null) return;
        try {
            cache.evictAll();
        } catch (IOException e) {
            // Damaged: remove the files themselves.
            closeCache();
            deleteAll(imageDir);
            openCache();
            if (current != null) current.setCache(cache);
            if (cacheBytes() > 0) throw new RouteException("IO");
        }
    }

    private void openCache() {
        cache = cacheMax == 0 ? null : new Cache(imageDir, cacheMax);
    }

    private void closeCache() {
        try {
            if (cache != null) cache.close();
        } catch (IOException e) {
            // Its files are still valid.
        }
    }

    synchronized void shutdown() {
        if (current != null) current.close();
        closeCache();
    }

    private static void deleteAll(File f) {
        File[] inside = f.listFiles();
        if (inside != null) for (File x : inside) deleteAll(x);
        f.delete();
    }
}
