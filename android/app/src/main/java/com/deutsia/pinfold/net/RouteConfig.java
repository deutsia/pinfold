package com.deutsia.pinfold.net;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import okhttp3.HttpUrl;

/** Where pictures come from: Pinterest itself, or one Binternet instance. Checked; anything doubtful is INVALID_ROUTE, there is no default. */
final class RouteConfig {
    private static final String LABEL = "[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?";
    /** At least two labels, and a last label that cannot be part of a number address such as 127.1 or 0x7f.1. */
    private static final Pattern NAME = Pattern.compile("(" + LABEL + "\\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?");
    private static final Pattern ONION = Pattern.compile("(.+\\.)?[a-z2-7]{56}\\.onion");
    private static final Pattern LOCAL = Pattern.compile(
        "(.+\\.)?(localhost|local|localdomain|internal|intranet|lan|home|corp|private|home\\.arpa|test|invalid)");
    /** HttpUrl repairs odd spellings; an address must not need repair. */
    private static final Pattern BASE = Pattern.compile("https?://[^/\\\\?#@%\\s]+(/[A-Za-z0-9._~-]+)*/?", Pattern.CASE_INSENSITIVE);
    private static final Pattern PICTURE =
        Pattern.compile("<img\\b[^<>]{0,2000}?\\ssrc\\s*=\\s*[\"']?([^\"'\\s<>]{1,2000})", Pattern.CASE_INSENSITIVE);
    /** Not after a second slash: that would be the address at Pinterest itself. */
    private static final Pattern IN_PATH = Pattern.compile("(^|(?<!/)/)i\\.pinimg\\.com/");

    final Transport.Via via;
    /** Address of the instance without a trailing slash. Null: Pinterest itself. */
    final String base;
    /** The two forms in which instances give out pictures: /i.pinimg.com/... or /image_proxy.php?url=... */
    final boolean imagesByPath;
    private final HttpUrl baseUrl;

    private RouteConfig(Transport.Via via, String base, boolean imagesByPath) {
        this.via = via;
        this.base = base;
        this.baseUrl = base == null ? null : HttpUrl.parse(base);
        this.imagesByPath = imagesByPath;
    }

    static RouteConfig parse(JSONObject o) throws RouteException {
        Object mode = o == null ? null : o.opt("mode");
        if ("direct".equals(mode)) return new RouteConfig(Transport.Via.PLAIN, null, false);
        // Also what the first preview stored for its Tor and proxy modes.
        if (!"instance".equals(mode)) throw invalid();
        Object images = o.opt("images");
        Object given = o.opt("base");
        if (!(given instanceof String) || images != null && !images.equals("query") && !images.equals("path")) throw invalid();
        String base = ((String) given).trim();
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
        return new RouteConfig(via, clean, "path".equals(images));
    }

    private static RouteException invalid() {
        return new RouteException("INVALID_ROUTE");
    }

    JSONObject toJson() {
        try {
            JSONObject o = new JSONObject().put("mode", isInstance() ? "instance" : "direct");
            if (isInstance()) o.put("base", base).put("images", imagesByPath ? "path" : "query");
            return o;
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    boolean isInstance() {
        return base != null;
    }

    /** What stays hidden: 0 nothing, 1 the user from Pinterest, 2 the internet address from everybody at the other end. */
    int privacy() {
        return !isInstance() ? 0 : via == Transport.Via.PLAIN ? 1 : 2;
    }

    /** The form of picture address that a page of search results uses, or null when it shows none. */
    static Boolean picturesByPath(String page) {
        for (Matcher m = PICTURE.matcher(page); m.find(); ) {
            if (m.group(1).contains("image_proxy.php?")) return false;
            if (IN_PATH.matcher(m.group(1)).find()) return true;
        }
        return null;
    }

    /** The first pictures on a page of search results, as their addresses at Pinterest. */
    List<HttpUrl> pictures(String page, int max) {
        List<HttpUrl> found = new ArrayList<>();
        for (Matcher m = PICTURE.matcher(page); found.size() < max && m.find(); ) {
            HttpUrl u = baseUrl.resolve(m.group(1).replace("&amp;", "&"));
            String proxied = u != null && u.encodedPath().endsWith("/image_proxy.php") ? u.queryParameter("url") : null;
            if (proxied != null) u = baseUrl.resolve(proxied);
            if (u == null) continue;
            Matcher path = IN_PATH.matcher(u.encodedPath());
            HttpUrl picture = HostPolicy.image(path.find() ? "https:/" + u.encodedPath().substring(path.start()) : u.toString());
            if (picture != null && !found.contains(picture)) found.add(picture);
        }
        return found;
    }

    RouteConfig withPicturesByPath(boolean byPath) {
        return new RouteConfig(via, base, byPath);
    }

    /** True for addresses at the instance itself. */
    boolean owns(HttpUrl url) {
        return baseUrl != null
            && url.scheme().equals(baseUrl.scheme())
            && url.host().equals(baseUrl.host())
            && url.port() == baseUrl.port()
            && (url.encodedPath() + "/").startsWith(baseUrl.encodedPath().equals("/") ? "/" : baseUrl.encodedPath() + "/");
    }

    /** Where a picture is loaded from. */
    HttpUrl imageUrl(HttpUrl canonical) {
        if (!isInstance()) return canonical;
        if (imagesByPath) return HttpUrl.get(base + "/" + canonical.host() + canonical.encodedPath());
        return HttpUrl.get(base + "/image_proxy.php").newBuilder().addQueryParameter("url", canonical.toString()).build();
    }
}
