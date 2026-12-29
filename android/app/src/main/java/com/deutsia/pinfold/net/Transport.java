package com.deutsia.pinfold.net;

import java.io.IOException;
import java.net.Authenticator;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.PasswordAuthentication;
import java.net.Proxy;
import java.net.UnknownHostException;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.logging.Level;
import java.util.logging.Logger;

import okhttp3.Cache;
import okhttp3.Call;
import okhttp3.Connection;
import okhttp3.ConnectionPool;
import okhttp3.ConnectionSpec;
import okhttp3.CookieJar;
import okhttp3.Dns;
import okhttp3.EventListener;
import okhttp3.HttpUrl;
import okhttp3.Interceptor;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import okio.Buffer;
import okio.ForwardingSource;
import okio.Okio;

/**
 * The connections to Pinterest or to one instance. It is made for one RouteConfig and closed when that changes.
 * After close() no request of any kind can start or continue on it.
 */
final class Transport {
    /** SOCKS leads to .onion through the Tor app on this phone, HTTP to .i2p through the I2P app. */
    enum Via { PLAIN, SOCKS, HTTP }

    static final String USER_AGENT =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
    private static final String LOCALHOST = "127.0.0.1";
    private static final int MAX_REDIRECTS = 3;
    /** Held here because the JVM forgets the level of a logger nobody refers to. */
    private static final List<Logger> QUIET = new ArrayList<>();
    private static volatile String socksUser = "";

    /** Only its form of picture address is ever replaced. */
    volatile RouteConfig route;
    final int epoch;
    /** How long one step of a request may take. */
    final int timeoutMs;
    private final Env env;
    private final Via via;
    private final ConnectionPool pool = new ConnectionPool(8, 2, TimeUnit.MINUTES);
    private final Set<Flight> flights = ConcurrentHashMap.newKeySet();
    private volatile boolean closed;
    private final OkHttpClient plain;
    private final OkHttpClient text;
    private final OkHttpClient share;
    private volatile OkHttpClient images;

    Transport(RouteConfig route, int epoch, Env env, Cache cache) {
        this.route = route;
        this.epoch = epoch;
        this.env = env;
        this.via = route.via;
        int ms = env.timeoutMs != 0 ? env.timeoutMs : timeoutFor(via);
        this.timeoutMs = ms;
        OkHttpClient.Builder b = new OkHttpClient.Builder()
            .connectionPool(pool)
            .cookieJar(CookieJar.NO_COOKIES)
            .followRedirects(false)
            .followSslRedirects(false)
            .proxy(proxy())
            .dns(dns())
            .socketFactory(env.sockets)
            .connectionSpecs(via == Via.PLAIN
                ? Collections.singletonList(ConnectionSpec.MODERN_TLS)
                : Arrays.asList(ConnectionSpec.MODERN_TLS, ConnectionSpec.CLEARTEXT))
            .connectTimeout(ms, TimeUnit.MILLISECONDS)
            .readTimeout(ms, TimeUnit.MILLISECONDS)
            .writeTimeout(ms, TimeUnit.MILLISECONDS)
            .eventListenerFactory(call -> {
                Flight f = call.request().tag(Flight.class);
                return f != null ? f : EventListener.NONE;
            })
            .addInterceptor(this::policed)
            .addNetworkInterceptor(this::lastCheck);
        if (env.ssl != null) b.sslSocketFactory(env.ssl, env.trust);
        plain = b.build();
        text = plain.newBuilder().callTimeout(3L * ms, TimeUnit.MILLISECONDS).build();
        // A whole collection, up to 4 MB, also over a weak connection. The server waits a little longer than these five minutes.
        share = plain.newBuilder().callTimeout(20L * ms, TimeUnit.MILLISECONDS).build();
        setCache(cache);
        if (via == Via.SOCKS) newSocksUser();
        silence();
    }

    private static int timeoutFor(Via via) {
        return via == Via.HTTP ? 60_000 : via == Via.SOCKS ? 30_000 : 15_000;
    }

    private Proxy proxy() {
        if (via == Via.PLAIN) return Proxy.NO_PROXY;
        return via == Via.SOCKS
            ? new Proxy(Proxy.Type.SOCKS, InetSocketAddress.createUnresolved(LOCALHOST, env.torPort))
            : new Proxy(Proxy.Type.HTTP, InetSocketAddress.createUnresolved(LOCALHOST, env.i2pPort));
    }

    private Dns dns() {
        if (via == Via.PLAIN) return this::publicAddresses;
        return host -> {
            // Where the I2P app listens. A number, so nobody is asked for it.
            if (via == Via.HTTP && host.equals(LOCALHOST)) return Collections.singletonList(InetAddress.getByName(LOCALHOST));
            throw new UnknownHostException("not looked up");
        };
    }

    private List<InetAddress> publicAddresses(String host) throws UnknownHostException {
        List<InetAddress> found = new ArrayList<>();
        for (InetAddress a : env.dns.lookup(host)) if (HostPolicy.isPublic(a)) found.add(a);
        if (!found.isEmpty()) return found;
        UnknownHostException e = new UnknownHostException("no public address");
        e.initCause(new RouteException("NOT_ALLOWED"));
        throw e;
    }

    /** Tor gives connections with different user names different paths, so what comes later cannot be joined to what was before. */
    private static void newSocksUser() {
        byte[] b = new byte[12];
        new SecureRandom().nextBytes(b);
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format(Locale.ROOT, "%02x", x));
        socksUser = s.toString();
        Authenticator.setDefault(new Authenticator() {
            @Override
            protected PasswordAuthentication getPasswordAuthentication() {
                if (!"SOCKS5".equalsIgnoreCase(getRequestingProtocol())) return null;
                return new PasswordAuthentication(socksUser, socksUser.toCharArray());
            }
        });
    }

    /** OkHttp's own warnings name hosts. */
    private static synchronized void silence() {
        if (!QUIET.isEmpty()) return;
        for (String name : new String[] {"okhttp3", "okhttp3.OkHttpClient", "okhttp3.internal.http2.Http2",
            "okhttp3.internal.concurrent.TaskRunner"}) {
            Logger l = Logger.getLogger(name);
            l.setLevel(Level.OFF);
            QUIET.add(l);
        }
    }

    void setCache(Cache cache) {
        images = plain.newBuilder().cache(cache).build();
    }

    void close() {
        closed = true;
        for (Flight f : flights) f.cancel();
        pool.evictAll();
    }

    /** The answer to a request of this app. The caller closes it. */
    Response send(Kind kind, HttpUrl url, Flight flight) throws RouteException {
        return send(kind, url, flight, null);
    }

    /** With a text it is sent there. Only a shared collection ever is. */
    Response send(Kind kind, HttpUrl url, Flight flight, String text) throws RouteException {
        if (text != null && kind != Kind.SHARE) throw new RouteException("NOT_ALLOWED");
        HostPolicy.check(route, kind, url);
        try {
            Request.Builder b = request(kind, url, flight);
            if (text != null) b.put(okhttp3.RequestBody.create(text, okhttp3.MediaType.get("text/plain; charset=utf-8")));
            return client(kind).newCall(b.build()).execute();
        } catch (IOException | IllegalStateException e) {
            throw explain(e, flight);
        }
    }

    RouteException explain(Exception e, Flight flight) {
        return flight.explain(e, route.isInstance(), env.online.getAsBoolean());
    }

    /** For the player: keeps the address and the byte range of each request and nothing else. */
    Call.Factory player() {
        return original -> {
            Request.Builder b = request(Kind.VIDEO, original.url(), new Flight());
            String range = original.header("Range");
            if (range != null && range.matches("bytes=\\d*-\\d*")) b.header("Range", range);
            if ("identity".equals(original.header("Accept-Encoding"))) b.header("Accept-Encoding", "identity");
            return plain.newCall(b.build());
        };
    }

    private OkHttpClient client(Kind kind) {
        if (kind == Kind.IMAGE) return images;
        if (kind == Kind.SHARE) return share;
        return kind == Kind.VIDEO ? plain : text;
    }

    private static Request.Builder request(Kind kind, HttpUrl url, Flight flight) {
        Request.Builder b = new Request.Builder().url(url).header("User-Agent", USER_AGENT)
            .tag(Kind.class, kind).tag(Flight.class, flight);
        if (kind == Kind.API) b.header("X-Pinterest-PWS-Handler", "www/search/[scope].js");
        return b;
    }

    /** Runs before any connection is made: checks the address, follows redirects by hand, keeps track of the call. */
    private Response policed(Interceptor.Chain chain) throws IOException {
        Request request = chain.request();
        Kind kind = request.tag(Kind.class);
        Flight flight = request.tag(Flight.class);
        if (kind == null || flight == null) throw new RouteException("NOT_ALLOWED");
        flights.add(flight);
        boolean handedOver = false;
        try {
            flight.started(chain.call());
            // The phone takes the end of a text long before it is sent, and only then the wait for the answer begins.
            if (request.body() != null) chain = chain.withReadTimeout(6 * timeoutMs, TimeUnit.MILLISECONDS);
            // Order matters: close() sets the flag first and cancels the listed flights second.
            if (closed) throw new RouteException("CANCELLED");
            for (int hop = 0; ; hop++) {
                HostPolicy.check(route, kind, request.url());
                Response response = chain.proceed(request);
                String location = kind == Kind.SHORT_LINK || !isRedirect(response.code()) ? null : response.header("Location");
                if (location == null) {
                    Response tracked = response.newBuilder().body(new TrackedBody(response.body(), flight)).build();
                    handedOver = true;
                    return tracked;
                }
                response.close();
                HttpUrl next = request.url().resolve(location);
                if (next == null || hop == MAX_REDIRECTS) throw new RouteException("BAD_CONTENT");
                request = request.newBuilder().url(next).build();
            }
        } catch (IOException | IllegalStateException e) {
            throw explain(e, flight);
        } finally {
            if (!handedOver) land(flight);
        }
    }

    private static boolean isRedirect(int status) {
        return status >= 301 && status <= 303 || status == 307 || status == 308;
    }

    private void land(Flight flight) {
        flights.remove(flight);
        if (closed) pool.evictAll();
    }

    /** Runs on the open connection, just before anything is written to it. */
    private Response lastCheck(Interceptor.Chain chain) throws IOException {
        Request request = chain.request();
        Connection connection = chain.connection();
        Proxy.Type expected = via == Via.PLAIN ? Proxy.Type.DIRECT : via == Via.SOCKS ? Proxy.Type.SOCKS : Proxy.Type.HTTP;
        if (closed) throw new RouteException("CANCELLED");
        if (connection == null || connection.route().proxy().type() != expected) throw new RouteException("NOT_ALLOWED");
        Kind kind = request.tag(Kind.class);
        HostPolicy.check(route, kind, request.url());
        Response response = chain.proceed(request);
        if (kind != Kind.IMAGE) return response;
        // Only real pictures are stored, and those for as long as there is room, whatever the server says.
        boolean keep = response.code() == 200 && response.header("Content-Encoding") == null
            && response.body().contentLength() <= RouterCore.MAX_IMAGE;
        if (keep) {
            MediaType type = MediaType.of(response.peekBody(MediaType.HEAD).bytes());
            keep = type != null && type.isImage() && type.agreesWith(response.header("Content-Type"));
        }
        return response.newBuilder().removeHeader("Set-Cookie").removeHeader("Vary").removeHeader("Pragma").removeHeader("Expires")
            .header("Cache-Control", keep ? "max-age=31536000, immutable" : "no-store").build();
    }

    /** Keeps the call cancellable until its body is closed, and reports read failures as router codes. */
    private final class TrackedBody extends ResponseBody {
        private final ResponseBody body;
        private final okio.BufferedSource source;

        TrackedBody(ResponseBody body, Flight flight) {
            this.body = body;
            this.source = Okio.buffer(new ForwardingSource(body.source()) {
                @Override
                public long read(Buffer sink, long count) throws IOException {
                    if (flight.isCancelled()) throw new RouteException("CANCELLED");
                    try {
                        return super.read(sink, count);
                    } catch (IOException | IllegalStateException e) {
                        throw explain(e, flight);
                    }
                }

                @Override
                public void close() throws IOException {
                    land(flight);
                    super.close();
                }
            });
        }

        @Override
        public okhttp3.MediaType contentType() {
            return body.contentType();
        }

        @Override
        public long contentLength() {
            return body.contentLength();
        }

        @Override
        public okio.BufferedSource source() {
            return source;
        }
    }
}
