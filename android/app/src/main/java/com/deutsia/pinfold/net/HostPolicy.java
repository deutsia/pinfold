package com.deutsia.pinfold.net;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

import okhttp3.HttpUrl;

/** Decides which addresses may be contacted. Works on parsed addresses only. */
final class HostPolicy {
    enum Page { BUNDLED, PICTURE, INLINE, REFUSED }

    private static final Pattern PASTE = Pattern.compile("/[A-Za-z0-9.]{1,32}");
    private static final Pattern PIN_IT = Pattern.compile("/[A-Za-z0-9]{1,32}/?");

    /** Where pin.it sends every link. Only this address there knows what a short link leads to. */
    private static final Pattern SHORTENER = Pattern.compile("/url_shortener/[A-Za-z0-9]{1,32}/redirect/");
    /**
     * The page adds a number to load a picture again whose copy has changed, and `own` in front of it when nobody may be
     * asked for the picture.
     */
    private static final Pattern ADDED = Pattern.compile("\\d{1,9}|own\\d{0,9}");
    private static final Pattern SHARED = Pattern.compile("/s/[A-Za-z0-9_-]{22}");

    private HostPolicy() {}

    static void check(RouteConfig route, Kind kind, HttpUrl url) throws RouteException {
        if (route.isInstance()) {
            if (kind != Kind.INSTANCE_SEARCH && kind != Kind.IMAGE) throw new RouteException("NOT_ON_ROUTE");
        } else if (kind == Kind.INSTANCE_SEARCH) {
            throw new RouteException("NOT_ON_ROUTE");
        }
        if (url == null || !url.username().isEmpty() || !url.password().isEmpty() || !allowed(route, kind, url)) {
            throw new RouteException("NOT_ALLOWED");
        }
    }

    private static boolean allowed(RouteConfig route, Kind kind, HttpUrl url) {
        if (route.isInstance()) return route.owns(url);
        if (!url.isHttps() || url.port() != 443) return false;
        String host = url.host();
        String path = url.encodedPath();
        switch (kind) {
            case API:
                return host.equals("www.pinterest.com") && path.startsWith("/resource/");
            case IMAGE:
                return isImageHost(host);
            case VIDEO:
                return isImageHost(host) || host.equals("v1.pinimg.com");
            case LEGACY_SHARE:
                return host.equals("paste.rs") && url.encodedQuery() == null && PASTE.matcher(path).matches();
            case SHARE:
                return host.equals("pinfold.deutsia.com") && url.encodedQuery() == null && SHARED.matcher(path).matches();
            case SHORT_LINK:
                return url.encodedQuery() == null && (host.equals("pin.it") && PIN_IT.matcher(path).matches()
                    || host.equals("api.pinterest.com") && SHORTENER.matcher(path).matches());
            default:
                return false;
        }
    }

    static boolean isImageHost(String host) {
        return host.equals("i.pinimg.com") || host.equals("s.pinimg.com");
    }

    /** The address as a canonical https picture address, or null. */
    static HttpUrl image(String url) {
        HttpUrl u = url == null ? null : HttpUrl.parse(url);
        if (u == null || !u.isHttps() || u.port() != 443 || !isImageHost(u.host())) return null;
        if (!u.username().isEmpty() || !u.password().isEmpty() || u.encodedQuery() != null || u.encodedPath().length() < 2) return null;
        return u;
    }

    /** What the page may load, by address. */
    static Page page(String url) {
        if (url == null) return Page.REFUSED;
        String lower = url.toLowerCase(Locale.ROOT);
        // Both carry their content with them and cause no request.
        if (lower.startsWith("data:") || lower.startsWith("blob:https://localhost/")) return Page.INLINE;
        HttpUrl u = HttpUrl.parse(url);
        if (u == null || !u.isHttps() || !u.host().equals("localhost") || u.port() != 443) return Page.REFUSED;
        if (!u.username().isEmpty() || !u.password().isEmpty()) return Page.REFUSED;
        List<String> path = u.pathSegments();
        for (String segment : path) {
            // Capacitor's own doors to files and to the network.
            if (segment.startsWith("_capacitor_")) return Page.REFUSED;
        }
        return path.get(0).equals("_pf") ? Page.PICTURE : Page.BUNDLED;
    }

    /** https://localhost/_pf/i.pinimg.com/a.jpg gives https://i.pinimg.com/a.jpg. Null when it is not an allowed picture. */
    static String canonical(String pageUrl) {
        HttpUrl u = HttpUrl.parse(pageUrl);
        if (u == null || !u.encodedPath().startsWith("/_pf/")) return null;
        if (u.encodedQuery() != null && !ADDED.matcher(u.encodedQuery()).matches()) return null;
        String rest = u.encodedPath().substring("/_pf/".length());
        int slash = rest.indexOf('/');
        if (slash < 0 || !isImageHost(rest.substring(0, slash))) return null;
        HttpUrl image = image("https://" + rest);
        return image == null ? null : image.toString();
    }

    /** For an address that canonical() takes: only the copy on the phone is wanted. */
    static boolean isCopyOnly(String pageUrl) {
        HttpUrl u = HttpUrl.parse(pageUrl);
        return u != null && u.encodedQuery() != null && u.encodedQuery().startsWith("own");
    }

    /** False for loopback, private, link-local, reserved and multicast addresses, also when wrapped in IPv6. */
    static boolean isPublic(InetAddress address) {
        byte[] b = address.getAddress();
        if (address instanceof Inet4Address) return isPublic4(b, 0);
        int first = (b[0] & 0xFF) << 8 | b[1] & 0xFF;
        // NAT64, used by mobile networks without IPv4: judge the address inside.
        if (first == 0x64 && (b[2] & 0xFF) == 0xFF && (b[3] & 0xFF) == 0x9B) {
            for (int i = 4; i < 12; i++) if (b[i] != 0) return false;
            return isPublic4(b, 12);
        }
        // Only global unicast, without Teredo, documentation and 6to4.
        if (first < 0x2000 || first > 0x3FFF || first == 0x2002) return false;
        if (first == 0x2001) {
            int second = (b[2] & 0xFF) << 8 | b[3] & 0xFF;
            return second >= 0x200 && second != 0xDB8;
        }
        return true;
    }

    private static boolean isPublic4(byte[] b, int at) {
        int a = b[at] & 0xFF;
        int c = b[at + 1] & 0xFF;
        int d = b[at + 2] & 0xFF;
        if (a == 0 || a == 10 || a == 127 || a >= 224) return false;
        if (a == 100 && c >= 64 && c < 128) return false;
        if (a == 169 && c == 254) return false;
        if (a == 172 && c >= 16 && c < 32) return false;
        if (a == 192 && (c == 168 || c == 0 && (d == 0 || d == 2))) return false;
        if (a == 198 && (c == 18 || c == 19 || c == 51 && d == 100)) return false;
        return !(a == 203 && c == 0 && d == 113);
    }
}
