package com.deutsia.pinfold.net;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Locale;
import java.util.regex.Pattern;

import okhttp3.HttpUrl;

/** A checked route. Anything doubtful is INVALID_ROUTE; there is no default. */
final class RouteConfig {
    enum Mode { DIRECT, TOR, PROXY, INSTANCE }

    private static final String LABEL = "[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?";
    /** At least two labels, and a last label that cannot be part of a number address such as 127.1 or 0x7f.1. */
    private static final Pattern NAME = Pattern.compile("(" + LABEL + "\\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?");
    private static final Pattern SINGLE_NAME = Pattern.compile("[a-z]([a-z0-9-]{0,61}[a-z0-9])?");
    private static final String BYTE = "(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
    private static final Pattern IPV4 = Pattern.compile("(" + BYTE + "\\.){3}" + BYTE);
    private static final Pattern ONION = Pattern.compile("(.+\\.)?[a-z2-7]{56}\\.onion");
    private static final Pattern LOCAL = Pattern.compile(
        "(.+\\.)?(localhost|local|localdomain|internal|intranet|lan|home|corp|private|home\\.arpa|test|invalid)");
    /** HttpUrl repairs odd spellings; a route must not need repair. */
    private static final Pattern BASE = Pattern.compile("https?://[^/\\\\?#@%\\s]+(/[A-Za-z0-9._~-]+)*/?", Pattern.CASE_INSENSITIVE);

    final Mode mode;
    final Transport.Via via;
    /** tor: the SOCKS port. proxy: the proxy's port. */
    final int port;
    final String host;
    /** Instance address without a trailing slash. */
    final String base;
    final boolean imagesByPath;
    private final HttpUrl baseUrl;

    private RouteConfig(Mode mode, Transport.Via via, String host, int port, String base, boolean imagesByPath) {
        this.mode = mode;
        this.via = via;
        this.host = host;
        this.port = port;
        this.base = base;
        this.baseUrl = base == null ? null : HttpUrl.parse(base);
        this.imagesByPath = imagesByPath;
    }

    static RouteConfig parse(JSONObject o) throws RouteException {
        String mode = text(o, "mode");
        switch (mode) {
            case "direct":
                return new RouteConfig(Mode.DIRECT, Transport.Via.PLAIN, null, 0, null, false);
            case "tor":
                return new RouteConfig(Mode.TOR, Transport.Via.SOCKS, null, port(o), null, false);
            case "proxy":
                return proxy(o);
            case "instance":
                return instance(o);
            default:
                throw invalid();
        }
    }

    private static RouteConfig proxy(JSONObject o) throws RouteException {
        String type = text(o, "type");
        String host = text(o, "host").trim().toLowerCase(Locale.ROOT);
        if (!type.equals("socks5") && !type.equals("http")) throw invalid();
        boolean ok = IPV4.matcher(host).matches() || SINGLE_NAME.matcher(host).matches() || NAME.matcher(host).matches();
        // The proxy's own name is looked up by the phone, which must never happen with these two.
        if (!ok || host.length() > 253 || host.endsWith(".onion") || host.endsWith(".i2p")) throw invalid();
        return new RouteConfig(Mode.PROXY, type.equals("http") ? Transport.Via.HTTP : Transport.Via.SOCKS, host, port(o), null, false);
    }

    private static RouteConfig instance(JSONObject o) throws RouteException {
        String images = text(o, "images");
        String base = text(o, "base").trim();
        if (!images.equals("query") && !images.equals("path")) throw invalid();
        HttpUrl u = BASE.matcher(base).matches() ? HttpUrl.parse(base) : null;
        if (u == null) throw invalid();
        String host = u.host();
        if (host.length() > 253 || !NAME.matcher(host).matches() || LOCAL.matcher(host).matches()) throw invalid();
        Transport.Via via;
        if (host.endsWith(".onion")) {
            if (!ONION.matcher(host).matches()) throw invalid();
            via = Transport.Via.SOCKS;
        } else if (host.endsWith(".i2p")) {
            if (u.isHttps()) throw invalid();
            via = Transport.Via.HTTP;
        } else {
            if (!u.isHttps()) throw invalid();
            via = Transport.Via.PLAIN;
        }
        String clean = u.toString();
        if (clean.endsWith("/")) clean = clean.substring(0, clean.length() - 1);
        return new RouteConfig(Mode.INSTANCE, via, null, 0, clean, images.equals("path"));
    }

    private static String text(JSONObject o, String key) throws RouteException {
        Object v = o == null ? null : o.opt(key);
        if (!(v instanceof String)) throw invalid();
        return (String) v;
    }

    private static int port(JSONObject o) throws RouteException {
        Object v = o.opt("port");
        if (!(v instanceof Integer) || (Integer) v < 1 || (Integer) v > 65535) throw invalid();
        return (Integer) v;
    }

    private static RouteException invalid() {
        return new RouteException("INVALID_ROUTE");
    }

    JSONObject toJson() {
        try {
            JSONObject o = new JSONObject().put("mode", mode.name().toLowerCase(Locale.ROOT));
            if (mode == Mode.TOR) o.put("port", port);
            if (mode == Mode.PROXY) {
                o.put("type", via == Transport.Via.HTTP ? "http" : "socks5").put("host", host).put("port", port);
            }
            if (mode == Mode.INSTANCE) o.put("base", base).put("images", imagesByPath ? "path" : "query");
            return o;
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** True for addresses at the instance itself. */
    boolean owns(HttpUrl url) {
        return baseUrl != null
            && url.scheme().equals(baseUrl.scheme())
            && url.host().equals(baseUrl.host())
            && url.port() == baseUrl.port()
            && (url.encodedPath() + "/").startsWith(baseUrl.encodedPath().equals("/") ? "/" : baseUrl.encodedPath() + "/");
    }

    /** Where this route gets a picture from. */
    HttpUrl imageUrl(HttpUrl canonical) {
        if (mode != Mode.INSTANCE) return canonical;
        if (imagesByPath) return HttpUrl.get(base + "/" + canonical.host() + canonical.encodedPath());
        return HttpUrl.get(base + "/image_proxy.php").newBuilder().addQueryParameter("url", canonical.toString()).build();
    }
}
