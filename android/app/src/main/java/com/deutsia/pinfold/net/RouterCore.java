package com.deutsia.pinfold.net;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import java.util.function.Predicate;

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
        /** The form of picture address the instance uses, when the test showed it. */
        final String images;

        TestResult(String code, long ms, String images) {
            this.code = code;
            this.ms = ms;
            this.images = images;
        }
    }

    static final long MAX_TEXT = 8L << 20;
    /** A page of results has some ten kilobytes. Home asks for several at once, and all of them have to fit into the memory. */
    static final long MAX_PAGE = 1L << 20;
    static final long MAX_IMAGE = 40L << 20;
    static final long MAX_VIDEO = 300L << 20;
    static final long DEFAULT_CACHE = 250L << 20;
    private static final int PREFETCH_MAX = 60;
    /** So many copies of saved pictures while the connection costs money, until it is free again or the app restarts: about 15 MB. */
    static final int KEEP_METERED = 150;
    /** So many are asked for then, also counting those that are gone, which cost next to nothing. */
    static final int KEEP_METERED_ASKED = 600;
    /** So many failures in a row, and after so many it goes on somewhere else in the library. */
    private static final int KEEP_TRIES = 5;
    private static final int KEEP_ELSEWHERE = 2;
    /** So many copies are fetched again in a larger size each time the app starts. */
    static final int KEEP_LARGER = 150;
    /** A copy that is smaller than asked for waits this long for the larger picture. */
    static final long LARGER_MS = 2000;
    /** Copies leave this much of the phone's storage free, for new pictures and for other apps. */
    static final long KEEP_FREE = 500L << 20;
    /** Good instances fail now and then, so one lost picture says nothing. */
    private static final int TEST_PICTURES = 3;
    static final long TEST_AGAIN_MS = 1000;
    private static final Set<String> NO_WAY_OUT = Set.of("BLOCKED", "OFFLINE", "ROUTE_DOWN");
    /** RouteConfig.privacy() of a setting that can no longer be read. */
    private static final int UNKNOWN = 2;

    private final Env env;
    private final Prefs prefs;
    private final Kept kept;
    private final File imageDir;
    private final File tempDir;
    private final Set<Transport> tests = ConcurrentHashMap.newKeySet();
    private final Map<String, Flight> named = new ConcurrentHashMap<>();
    private volatile Transport current;
    /** An instance was in use since the app started. */
    private volatile boolean hadInstance;
    /** Kept.name() of the saved pictures that Pinterest was asked for since no instance is on. */
    private final Set<String> told = ConcurrentHashMap.newKeySet();
    /** How often an instance was turned on or off, or another one chosen. */
    private int switches;
    private String blocked = "unset";
    /** RouteConfig.privacy() of what was used last. Anything that hides less has to be confirmed. */
    private int guard;
    private int epoch = 1;
    private long cacheMax;
    private Cache cache;
    private Consumer<String> listener;
    private volatile Runnable pictureListener;

    RouterCore(Env env, Prefs prefs, File cacheDir, File filesDir) {
        this.kept = new Kept(new File(filesDir, "saved"));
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
        guard = UNKNOWN;
        try {
            JSONObject o = new JSONObject(text);
            if (o.optInt("v") != 1) return;
            if (o.has("blocked")) {
                String reason = o.optString("blocked");
                if (!isReason(reason)) return;
                blocked = reason;
                guard = o.optInt("guard", UNKNOWN);
                return;
            }
            RouteConfig route = RouteConfig.parse(o.optJSONObject("config"));
            current = new Transport(route, epoch, env, cache);
            blocked = null;
            hadInstance = route.isInstance();
            guard = route.privacy();
        } catch (JSONException | RouteException e) {
            // Stays damaged.
        }
    }

    private static boolean isReason(String s) {
        return "unset".equals(s) || "damaged".equals(s) || "retired-instance".equals(s);
    }

    // Pinterest or an instance

    synchronized void onChange(Consumer<String> l) {
        listener = l;
    }

    /** Does nothing when another listener has taken over. */
    synchronized void offChange(Consumer<String> l) {
        if (listener == l) listener = null;
    }

    /** Called for each whole picture that the instance in use has sent, on any thread. */
    void onPicture(Runnable l) {
        pictureListener = l;
    }

    synchronized void offPicture(Runnable l) {
        if (pictureListener == l) pictureListener = null;
    }

    private void pictureCame(Transport t) {
        Runnable l = pictureListener;
        if (t == current && l != null) l.run();
    }

    synchronized String stateJson() {
        RouteConfig route = current == null ? null : current.route;
        boolean any = route != null;
        boolean full = any && !route.isInstance();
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

    synchronized String setRoute(JSONObject config, boolean confirmed) throws RouteException {
        RouteConfig route = RouteConfig.parse(config);
        if (route.privacy() < guard && !confirmed) throw new RouteException("NEEDS_CONFIRM");
        store(new String[] {"config"}, route.toJson());
        guard = route.privacy();
        return change(route, null);
    }

    synchronized String block(String reason) throws RouteException {
        if (!isReason(reason)) throw new RouteException("INVALID_ROUTE");
        // The retired instances were on the open web.
        int least = "damaged".equals(reason) ? UNKNOWN : "retired-instance".equals(reason) ? 1 : 0;
        guard = Math.max(guard, least);
        RouteException failed = null;
        try {
            store(new String[] {"blocked", "guard"}, reason, guard);
        } catch (RouteException e) {
            failed = e;
        }
        // Blocking takes effect at once, even when it could not be stored.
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
        boolean switched = isSwitch(old == null ? null : old.route, blocked, route);
        epoch++;
        blocked = reason;
        if (route != null && route.isInstance()) {
            hadInstance = true;
            told.clear();
        }
        current = next;
        if (old != null) old.close();
        if (switched) {
            switches++;
            kept.routeSwitched();
        }
        for (Transport t : tests) t.close();
        String state = stateJson();
        if (listener != null) listener.accept(state);
        return state;
    }

    /** Not when somebody chooses Pinterest for the first time: until then nothing could be fetched. */
    private static boolean isSwitch(RouteConfig old, String blocked, RouteConfig next) {
        if (old == null) return next != null && (next.isInstance() || !"unset".equals(blocked));
        if (next == null) return old.isInstance();
        return !sender(old).equals(sender(next));
    }

    /** "" for Pinterest, or the address of an instance. */
    private static String sender(RouteConfig route) {
        return route.isInstance() ? route.base.toString() : "";
    }

    private static char stamp(Transport t) {
        return t.route.isInstance() ? Kept.INSTANCE : Kept.PINTEREST;
    }

    private Transport route() throws RouteException {
        Transport t = current;
        if (t == null) throw new RouteException("BLOCKED");
        return t;
    }

    TestResult test(JSONObject config, boolean confirmed) {
        return test(new Flight(), config, confirmed);
    }

    TestResult test(String id, Flight flight, JSONObject config, boolean confirmed) {
        try {
            return test(flight, config, confirmed);
        } finally {
            named.remove(id, flight);
        }
    }

    /** One small search through the given instance and one of the pictures it finds, without switching to it. */
    private TestResult test(Flight flight, JSONObject config, boolean confirmed) {
        long start = System.nanoTime();
        String code = null;
        String images = null;
        Transport t = null;
        try {
            RouteConfig route = RouteConfig.parse(config);
            if (!route.isInstance()) throw new RouteException("INVALID_ROUTE");
            synchronized (this) {
                // The test itself would already show the real address.
                if (route.privacy() < guard && !confirmed) throw new RouteException("NEEDS_CONFIRM");
                t = new Transport(route, 0, env, null);
                tests.add(t);
            }
            Reply r = testSearch(t, flight, route);
            Boolean byPath = RouteConfig.picturesByPath(r.body);
            List<HttpUrl> pictures = testResults(route, r);
            // Everybody has pictures of flowers. Without any the instance gets nothing from Pinterest.
            if (pictures.isEmpty()) {
                throw new RouteException(refusal(r.status));
            }
            if (byPath != null) {
                images = byPath ? "path" : "query";
                t.route = route.withPicturesByPath(byPath);
            }
            testPictures(t, flight, pictures);
        } catch (RouteException e) {
            code = e.code;
        } finally {
            if (t != null) {
                tests.remove(t);
                t.close();
            }
        }
        return new TestResult(code, "INVALID_ROUTE".equals(code) ? 0 : (System.nanoTime() - start) / 1_000_000, images);
    }

    /** Of these only BAD_CONTENT stays the same when it is tried again. */
    private static String refusal(int status) {
        return status == 429 ? "TOO_MANY" : status >= 500 ? "SERVER_ERROR" : "BAD_CONTENT";
    }

    /** Asks a second time after an answer that a good instance gives now and then, just as a search does. */
    private static Reply testSearch(Transport t, Flight flight, RouteConfig route) throws RouteException {
        HttpUrl url = HttpUrl.get(route.base + "/search.php?q=flowers");
        Reply r = exchange(t, flight, Kind.INSTANCE_SEARCH, url, null);
        if (r.status == 404 || r.status == 429 || !testResults(route, r).isEmpty()) return r;
        // In short steps, so that Stop ends it.
        for (int i = 0; i < 10; i++) {
            if (flight.isCancelled()) throw new RouteException("CANCELLED");
            try {
                Thread.sleep(TEST_AGAIN_MS / 10);
            } catch (InterruptedException e) {
                throw new RouteException("CANCELLED");
            }
        }
        if (flight.isCancelled()) throw new RouteException("CANCELLED");
        return exchange(t, flight, Kind.INSTANCE_SEARCH, url, null);
    }

    private static List<HttpUrl> testResults(RouteConfig route, Reply r) {
        // Bot checks and login pages also answer with 200.
        // Some instances have pages of their own. Pinterest's pictures by way of the instance are proof enough.
        boolean known = r.status == 200
            && (RouteConfig.picturesByPath(r.body) != null || r.body.contains("img-container") || r.body.contains("img-result"));
        return known ? route.pictures(r.body, TEST_PICTURES) : List.of();
    }

    /** Returns once one of them has come through the instance. */
    private static void testPictures(Transport t, Flight flight, List<HttpUrl> pictures) throws RouteException {
        long start = System.nanoTime();
        for (int i = 0; i < TEST_PICTURES; i++) {
            try (ImageReply r = openImage(t, flight, pictures.get(i % pictures.size()).toString())) {
                if (r.status == 200) return;
            } catch (RouteException e) {
                if (e.code.equals("CANCELLED") || e.code.equals("OFFLINE")) throw e;
            } catch (IOException e) {
                // It came, and closing it failed.
                return;
            }
            // Nobody wants to wait three times for one that is silent.
            if (System.nanoTime() - start >= t.timeoutMs * 1_000_000L) break;
        }
        throw new RouteException("NO_PICTURES");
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
        return run(id, flight, kind, url, null);
    }

    Reply run(String id, Flight flight, String kind, String url, String text) throws RouteException {
        try {
            if (flight.isCancelled()) throw new RouteException("CANCELLED");
            Transport t = route();
            Reply r = exchange(t, flight, Kind.fromPage(kind), url == null ? null : HttpUrl.parse(url), text);
            if (t.route.isInstance() && r.status == 200) learn(t, r.body);
            return r;
        } finally {
            named.remove(id, flight);
        }
    }

    /** Search results show in which form this instance gives out pictures. Nobody has to be asked. */
    private void learn(Transport t, String page) {
        Boolean byPath = RouteConfig.picturesByPath(page);
        synchronized (this) {
            if (byPath == null || byPath == t.route.imagesByPath || t != current) return;
            t.route = t.route.withPicturesByPath(byPath);
            try {
                store(new String[] {"config"}, t.route.toJson());
            } catch (RouteException e) {
                // The next search tells it again.
            }
        }
    }

    private static Reply exchange(Transport t, Flight flight, Kind kind, HttpUrl url, String send) throws RouteException {
        try (Response r = t.send(kind, url, flight, send)) {
            ResponseBody body = r.body();
            Buffer text = new Buffer();
            long max = kind == Kind.INSTANCE_SEARCH ? MAX_PAGE : MAX_TEXT;
            try (BufferedSource in = limited(body.source(), body.contentLength(), max)) {
                in.readAll(text);
            }
            if (flight.isCancelled()) throw new RouteException("CANCELLED");
            okhttp3.MediaType type = body.contentType();
            java.nio.charset.Charset charset = type == null ? null : type.charset();
            String location = r.header("Location");
            HttpUrl target = kind == Kind.SHORT_LINK && location != null ? r.request().url().resolve(location) : null;
            return new Reply(r.code(), r.header("Content-Type", ""),
                withoutControls(text.readString(charset == null ? java.nio.charset.StandardCharsets.UTF_8 : charset)),
                target == null ? null : target.toString(), t.epoch);
        } catch (IOException e) {
            throw t.explain(e, flight);
        }
    }

    /** Spaces instead of control characters, which neither JSON nor HTML needs. On the way to the page each would become six characters. */
    private static String withoutControls(String text) {
        StringBuilder out = null;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c >= ' ' || c == '\t' || c == '\n' || c == '\r') continue;
            if (out == null) out = new StringBuilder(text);
            out.setCharAt(i, ' ');
        }
        return out == null ? text : out.toString();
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
        HttpUrl canonical = HostPolicy.image(canonicalUrl);
        Transport t = current;
        boolean larger = canonical != null && kept.isSmaller(canonical) && mayAskForLarger(t, canonical);
        ImageReply came = larger ? soon(t, canonicalUrl) : null;
        if (came != null) return copying(t, canonical, came);
        // Better small than not at all.
        ImageReply own = canonical == null ? null : kept.open(canonical);
        if (own != null) return own;
        Transport now = larger ? t : route();
        return copying(now, canonical, fetchImage(now, new Flight(), canonicalUrl));
    }

    /** Only what is on the phone: nobody is asked. */
    ImageReply openCopy(String canonicalUrl) {
        HttpUrl canonical = HostPolicy.image(canonicalUrl);
        ImageReply own = canonical == null ? null : kept.openAny(canonical);
        return own != null ? own : new ImageReply(404, null, new ByteArrayInputStream(new byte[0]));
    }

    /** What somebody looks at becomes the copy of a saved picture on its way to the screen, so it is not fetched twice. */
    private ImageReply copying(Transport t, HttpUrl canonical, ImageReply r) {
        char from = stamp(t);
        boolean keeps = r.status == 200 && kept.isWanted(canonical) && kept.isBetter(canonical, from) && kept.free(env.free) >= KEEP_FREE;
        return keeps ? kept.copying(canonical, r, from, () -> tell(t, canonical)) : r;
    }

    private synchronized void tell(Transport t, HttpUrl canonical) {
        if (t == current && !t.route.isInstance()) told.add(Kept.name(canonical));
    }

    /**
     * The user opened this picture. When its copy came from an instance, which may have sent a wrong one, Pinterest's own
     * takes its place. So it does when the copy is a small one that openImage() may not replace. Never with an instance
     * on. True when it looks different now.
     */
    boolean renew(String url) {
        HttpUrl canonical = HostPolicy.image(url);
        Transport t = current;
        if (canonical == null || t == null || t.route.isInstance()) return false;
        if (!kept.isDoubtful(canonical) && !(hadInstance && kept.isSmaller(canonical))) return false;
        if (kept.free(env.free) < KEEP_FREE) return false;
        HttpUrl address = kept.renewal(canonical);
        try (ImageReply r = fetchImage(t, new Flight(), address.toString())) {
            if (r.status != 200) return false;
            boolean changed = kept.renew(address, r);
            tell(t, canonical);
            return changed;
        } catch (IOException e) {
            // The old one stays. The next time it is opened it is tried again.
            return false;
        }
    }

    /** The picture if it begins to arrive within LARGER_MS, otherwise null. */
    private ImageReply soon(Transport t, String canonicalUrl) {
        Flight flight = new Flight();
        CompletableFuture<ImageReply> answer = new CompletableFuture<>();
        // On a thread of its own, because looking up an address cannot be cancelled.
        Thread thread = new Thread(() -> {
            ImageReply r = null;
            try {
                r = fetchImage(t, flight, canonicalUrl);
                if (r.status != 200) r = null;
            } catch (RouteException | RuntimeException e) {
                // The copy has to do.
            }
            if (answer.complete(r) || r == null) return;
            try {
                r.close();
            } catch (IOException e) {
                // Nobody waits for it any more.
            }
        }, "pinfold-larger");
        thread.setDaemon(true);
        thread.start();
        try {
            return answer.get(LARGER_MS, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (ExecutionException | TimeoutException e) {
            // Too late.
        }
        // It may have come just now.
        if (!answer.complete(null)) return answer.join();
        flight.cancel();
        return null;
    }

    /**
     * What was looked at through an instance stays on the screen after it is turned off, and Pinterest must not hear of
     * it before a tap. So the copies have to do until the app starts again, except those that Pinterest sent since.
     */
    private boolean mayAskForLarger(Transport t, HttpUrl canonical) {
        if (t == null) return false;
        if (t.route.isInstance() || !hadInstance) return true;
        String name = Kept.name(canonical);
        return name != null && told.contains(name);
    }

    private ImageReply fetchImage(Transport t, Flight flight, String canonicalUrl) throws RouteException {
        ImageReply r = openImage(t, flight, canonicalUrl);
        return r.sent && t.route.isInstance() ? r.whenRead(() -> pictureCame(t)) : r;
    }

    /** Shared by all calls of keep(): a board that is being saved makes one for each page. */
    private final AtomicInteger meteredLeft = new AtomicInteger(KEEP_METERED);
    private final AtomicInteger meteredAsks = new AtomicInteger(KEEP_METERED_ASKED);

    /**
     * Fetches a copy of each of these pictures that has none, one after another, and gives up when nothing can be
     * reached. The next call goes on from there. With `all` these are the only ones wanted, so other copies go, and
     * some of those that are smaller than asked for are fetched again. What was saved before an instance was turned on or
     * off is left out: the other side is asked only for what somebody looks at.
     */
    void keep(List<String> urls, boolean all) {
        keeping(urls, all).run();
    }

    /** Run the result to do it. It belongs to what is in use now, so a change ends it, also while it waits for its turn. */
    synchronized Runnable keeping(List<String> urls, boolean all) {
        Transport t = current;
        int before = switches;
        return () -> keep(t, before, urls, all);
    }

    private void keep(Transport t, int before, List<String> urls, boolean all) {
        List<HttpUrl> wanted = new ArrayList<>();
        for (String url : urls) {
            HttpUrl u = HostPolicy.image(url);
            if (u != null) wanted.add(u);
        }
        synchronized (this) {
            kept.want(wanted, all, switches != before);
        }
        if (all) kept.deleteOthers(wanted);
        if (t == null) return;
        boolean metered = env.metered.getAsBoolean();
        if (!metered) {
            meteredLeft.set(KEEP_METERED);
            meteredAsks.set(KEEP_METERED_ASKED);
        }
        if (!fetchCopies(t, wanted, kept::isMissing, metered) || !all || metered) return;
        Predicate<HttpUrl> tooSmall = url -> mayAskForLarger(t, url) && !kept.isMissing(url) && kept.isBetter(url, stamp(t));
        // Not always the same ones first, because some may be gone.
        Collections.shuffle(wanted);
        List<HttpUrl> small = new ArrayList<>();
        for (HttpUrl url : wanted) {
            if (small.size() == KEEP_LARGER) break;
            if (!kept.waits(url) && tooSmall.test(url)) small.add(url);
        }
        fetchCopies(t, small, tooSmall, false);
    }

    /** False when it gave up. */
    private boolean fetchCopies(Transport t, List<HttpUrl> urls, Predicate<HttpUrl> needed, boolean metered) {
        int trouble = 0;
        for (int i = 0; i < urls.size(); i++) {
            HttpUrl url = urls.get(i);
            if (t != current) return false;
            if (kept.waits(url) || !needed.test(url)) continue;
            if (kept.free(env.free) < KEEP_FREE) return false;
            String from = sender(t.route);
            if (kept.isGone(url, from)) continue;
            if (metered && (meteredLeft.get() <= 0 || meteredAsks.getAndDecrement() <= 0)) return false;
            boolean failed = false;
            try (ImageReply r = fetchImage(t, new Flight(), url.toString())) {
                if (r.status == 429) return false;
                if (r.status == 200) kept.add(url, r, stamp(t));
                else if (r.status < 429) {
                    if (r.status == 403 || r.status == 404 || r.status == 410) kept.noteGone(url, from);
                    continue;
                } else failed = true;
            } catch (IOException e) {
                // One picture can be missing or broken. Without a way out all of them would fail.
                if (e instanceof RouteException && NO_WAY_OUT.contains(((RouteException) e).code)) return false;
                failed = true;
            }
            if (metered) meteredLeft.getAndDecrement();
            trouble = failed ? trouble + 1 : 0;
            if (trouble == KEEP_TRIES) return false;
            // These may fail every time. The others are not to wait behind them for ever.
            if (trouble == KEEP_ELSEWHERE) Collections.shuffle(urls.subList(i + 1, urls.size()));
        }
        return true;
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
            return new ImageReply(200, type.mime, in.inputStream(), r.networkResponse() != null);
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

    /** It belongs to what is in use now. After a change it fetches nothing more. */
    Router.Files files() {
        Transport t = current;
        return (url, maxBytes) -> {
            Transport now = route();
            if (now != t) throw new RouteException("CANCELLED");
            return fetchToFile(t, url, maxBytes);
        };
    }

    Fetched fetchToFile(String canonicalUrl, long maxBytes) throws RouteException {
        return fetchToFile(route(), canonicalUrl, maxBytes);
    }

    private Fetched fetchToFile(Transport t, String canonicalUrl, long maxBytes) throws RouteException {
        HttpUrl url = HostPolicy.image(canonicalUrl);
        Kind kind = url == null ? Kind.VIDEO : Kind.IMAGE;
        url = url == null ? canonicalUrl == null ? null : HttpUrl.parse(canonicalUrl) : t.route.imageUrl(url);
        if (kind == Kind.VIDEO && (url == null || !url.host().equals("v1.pinimg.com"))) throw new RouteException("NOT_ALLOWED");
        Flight flight = new Flight();
        File file = null;
        boolean done = false;
        try (Response r = t.send(kind, url, flight)) {
            if (r.code() != 200) throw new RouteException(refusal(r.code()));
            long max = Math.min(maxBytes, kind == Kind.IMAGE ? MAX_IMAGE : MAX_VIDEO);
            try (BufferedSource in = limited(r.body().source(), r.body().contentLength(), max)) {
                byte[] head = head(in);
                MediaType type = checkedType(r, head);
                if (type.isImage() != (kind == Kind.IMAGE)) throw new RouteException("BAD_CONTENT");
                // Unlike mkdirs() it says why it failed, such as a full storage.
                Files.createDirectories(tempDir.toPath());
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
        if (t.route.isInstance()) throw new RouteException("NOT_ON_ROUTE");
        return t.player();
    }

    /**
     * Run the result to fetch them. It belongs to what is in use now, so a change ends it, also while it waits for its
     * turn. Failures are ignored: the picture is simply loaded later.
     */
    Runnable prefetch(List<String> urls) {
        Transport t = current;
        return () -> prefetch(t, urls);
    }

    private void prefetch(Transport t, List<String> urls) {
        if (t == null || cacheMax() == 0) return;
        for (String url : urls.subList(0, Math.min(urls.size(), PREFETCH_MAX))) {
            if (t != current) return;
            try (ImageReply r = fetchImage(t, new Flight(), url)) {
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
