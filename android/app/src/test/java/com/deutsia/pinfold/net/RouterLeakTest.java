package com.deutsia.pinfold.net;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.Timeout;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import okhttp3.Headers;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.mockwebserver.Dispatcher;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.RecordedRequest;
import okhttp3.mockwebserver.SocketPolicy;
import okio.Buffer;

public class RouterLeakTest {
    @Rule
    public final Timeout limit = Timeout.seconds(30);
    private TestNet net;

    @Before
    public void open() throws Exception {
        net = new TestNet();
    }

    @After
    public void close() throws Exception {
        net.close();
    }

    private interface Action {
        void run() throws Exception;
    }

    private static void rejects(String code, Action action) throws Exception {
        try {
            action.run();
        } catch (IOException e) {
            assertTrue(e.toString(), e instanceof RouteException);
            assertEquals(code, ((RouteException) e).code);
            return;
        }
        fail("expected " + code);
    }

    private void nothingOutsideSocks() {
        assertEquals(Collections.emptyList(), net.lookups);
        assertEquals(Collections.emptyList(), net.connections);
    }

    private void nothingSent() {
        nothingOutsideSocks();
        assertEquals(Collections.emptyList(), net.socks.targets);
        assertEquals(0, net.web.getRequestCount());
        assertEquals(0, net.plain.getRequestCount());
    }

    private RouterCore.Reply api(RouterCore core) throws IOException {
        return core.request("1", "api", TestNet.PIN);
    }

    private JSONObject state() throws Exception {
        return new JSONObject(net.core().stateJson());
    }

    private static MockResponse html(int status) {
        return new MockResponse().setResponseCode(status).setHeader("Content-Type", "text/html").setBody("<html>no</html>");
    }

    /** Every way to the network that the app has. */
    private List<Action> everything(RouterCore core) {
        return Arrays.asList(
            () -> api(core),
            () -> core.request("2", "legacy-share", "https://paste.rs/abc"),
            () -> core.request("3", "short-link", "https://pin.it/abc"),
            () -> core.openImage(TestNet.JPG),
            () -> core.fetchToFile(TestNet.JPG, 1 << 20),
            () -> core.fetchToFile(TestNet.MP4, 1 << 20),
            () -> core.mediaCalls().newCall(new Request.Builder().url(TestNet.MP4).build()).execute());
    }

    // Transport

    @Test
    public void torCarriesEverythingAndNamesAreNotLookedUp() throws Exception {
        RouterCore core = net.tor();
        net.web.enqueue(new MockResponse().setBody("{}"));
        net.web.enqueue(TestNet.picture());
        net.web.enqueue(new MockResponse().setBody("shared"));
        net.web.enqueue(new MockResponse().setResponseCode(206).setHeader("Content-Type", "video/mp4").setBody("abc"));
        assertEquals("{}", api(core).body);
        try (ImageReply r = core.openImage(TestNet.JPG)) {
            assertArrayEquals(TestNet.JPEG, TestNet.readAll(r.body));
        }
        assertEquals("shared", core.request("s", "legacy-share", "https://paste.rs/abc").body);
        try (Response r = core.mediaCalls().newCall(new Request.Builder().url(TestNet.MP4).build()).execute()) {
            assertEquals("abc", r.body().string());
        }
        assertEquals(Arrays.asList("www.pinterest.com:443", "i.pinimg.com:443", "paste.rs:443", "v1.pinimg.com:443"),
            net.socks.targets);
        nothingOutsideSocks();
    }

    @Test
    public void socks5ProxyBehavesLikeTor() throws Exception {
        RouterCore core = net.route("{\"mode\":\"proxy\",\"type\":\"socks5\",\"host\":\"127.0.0.1\",\"port\":" + net.socks.port() + "}");
        net.web.enqueue(new MockResponse().setBody("{}"));
        api(core);
        assertEquals(Collections.singletonList("www.pinterest.com:443"), net.socks.targets);
        nothingOutsideSocks();
    }

    @Test
    public void httpProxyLooksUpOnlyItselfAndLearnsNothingAboutTheApp() throws Exception {
        net.addresses.put("proxy.example", "127.0.0.1");
        try (TestNet proxy = new TestNet()) {
            proxy.web.useHttps(net.env.ssl, true);
            proxy.web.enqueue(new MockResponse().setSocketPolicy(SocketPolicy.UPGRADE_TO_SSL_AT_END).clearHeaders());
            proxy.web.enqueue(new MockResponse().setBody("{}"));
            RouterCore core = net.route("{\"mode\":\"proxy\",\"type\":\"http\",\"host\":\"proxy.example\",\"port\":"
                + proxy.web.getPort() + "}");
            assertEquals("{}", api(core).body);
            assertEquals(Collections.singletonList("proxy.example"), net.lookups);
            assertEquals(Collections.singletonList("127.0.0.1:" + proxy.web.getPort()), net.connections);
            RecordedRequest connect = proxy.web.takeRequest();
            assertEquals("CONNECT www.pinterest.com:443 HTTP/1.1", connect.getRequestLine());
            assertFalse(connect.getHeaders().toString().contains("okhttp"));
            assertEquals(0, net.web.getRequestCount());
        }
    }

    @Test
    public void i2pInstanceGoesToTheLocalHttpProxyOnly() throws Exception {
        try (TestNet i2p = new TestNet()) {
            net.env.i2pPort = i2p.plain.getPort();
            i2p.plain.enqueue(new MockResponse().setBody("page"));
            RouterCore core = net.instance("http://name.i2p");
            assertEquals("page", core.request("1", "instance-search", "http://name.i2p/search.php?q=x").body);
            assertEquals("GET http://name.i2p/search.php?q=x HTTP/1.1", i2p.plain.takeRequest().getRequestLine());
            assertFalse(net.lookups.contains("name.i2p"));
            assertEquals(Collections.singletonList("127.0.0.1:" + i2p.plain.getPort()), net.connections);
        }
    }

    @Test
    public void onionInstanceGoesThroughSocksWithItsName() throws Exception {
        RouterCore core = net.instance(TestNet.ONION);
        net.plain.enqueue(new MockResponse().setBody("page"));
        net.plain.enqueue(TestNet.picture());
        core.request("1", "instance-search", TestNet.ONION + "/search.php?q=x");
        core.openImage(TestNet.JPG).close();
        assertEquals(TestNet.ONION.substring(7) + ":80", net.socks.targets.get(0));
        net.plain.takeRequest();
        RecordedRequest image = net.plain.takeRequest();
        assertEquals("/image_proxy.php", image.getRequestUrl().encodedPath());
        assertEquals(TestNet.JPG, image.getRequestUrl().queryParameter("url"));
        nothingOutsideSocks();
    }

    @Test
    public void searchWordsDoNotChooseTheTransport() throws Exception {
        RouterCore core = net.direct();
        net.web.enqueue(new MockResponse().setBody("{}"));
        core.request("1", "api", "https://www.pinterest.com/resource/BaseSearchResource/get/?q=x.onion&r=name.b32.i2p");
        assertEquals(Collections.singletonList("151.101.0.84:443"), net.connections);
        assertEquals(Collections.emptyList(), net.socks.targets);
    }

    @Test
    public void directIgnoresAProxySetForTheWholePhone() throws Exception {
        java.net.ProxySelector old = java.net.ProxySelector.getDefault();
        java.net.ProxySelector.setDefault(new java.net.ProxySelector() {
            @Override
            public List<java.net.Proxy> select(java.net.URI uri) {
                return Collections.singletonList(new java.net.Proxy(java.net.Proxy.Type.HTTP,
                    new java.net.InetSocketAddress("127.0.0.1", 1)));
            }

            @Override
            public void connectFailed(java.net.URI uri, java.net.SocketAddress address, IOException e) {}
        });
        try {
            net.web.enqueue(new MockResponse().setBody("{}"));
            api(net.direct());
            assertEquals(Collections.singletonList("151.101.0.84:443"), net.connections);
        } finally {
            java.net.ProxySelector.setDefault(old);
        }
    }

    @Test
    public void torUserNameIsRandomAndNewForEachRoute() throws Exception {
        net.web.enqueue(new MockResponse());
        net.web.enqueue(new MockResponse());
        api(net.tor());
        api(net.tor());
        assertEquals(2, net.socks.users.size());
        assertNotEquals(net.socks.users.get(0), net.socks.users.get(1));
        assertTrue(net.socks.users.get(0).length() >= 16);
    }

    // Failing closed

    @Test
    public void stoppedSocksMeansRouteDownAndNoDirectConnection() throws Exception {
        RouterCore core = net.tor();
        net.socks.close();
        for (Action a : everything(core)) rejects("ROUTE_DOWN", a);
        core.prefetch(Collections.singletonList(TestNet.JPG));
        nothingSent();
    }

    @Test
    public void socksDyingLaterStillNeverFallsBack() throws Exception {
        RouterCore core = net.tor();
        net.web.enqueue(new MockResponse().setBody("{}"));
        api(core);
        net.socks.close();
        rejects("ROUTE_DOWN", () -> api(core));
        nothingOutsideSocks();
        assertEquals(1, net.web.getRequestCount());
    }

    @Test
    public void socksRefusalAndSilenceAreRouteDown() throws Exception {
        net.env.timeoutMs = 400;
        RouterCore core = net.tor();
        net.socks.reply = 1;
        rejects("ROUTE_DOWN", () -> api(core));
        net.socks.silent = true;
        rejects("ROUTE_DOWN", () -> api(core));
        nothingOutsideSocks();
        assertEquals(0, net.web.getRequestCount());
    }

    @Test
    public void stoppedHttpProxyIsRouteDown() throws Exception {
        RouterCore core = net.route("{\"mode\":\"proxy\",\"type\":\"http\",\"host\":\"127.0.0.1\",\"port\":1}");
        for (Action a : everything(core)) rejects("ROUTE_DOWN", a);
        assertEquals(new TreeSet<>(Collections.singletonList("127.0.0.1:1")), new TreeSet<>(net.connections));
        assertEquals(0, net.web.getRequestCount());
    }

    @Test
    public void missingRouteIsBlocked() throws Exception {
        for (Action a : everything(net.core())) rejects("BLOCKED", a);
        net.core().prefetch(Collections.singletonList(TestNet.JPG));
        assertEquals("unset", state().getString("blocked"));
        assertTrue(state().isNull("config"));
        for (String cap : new String[] {"search", "browse", "images", "video"}) {
            assertFalse(cap, state().getJSONObject("caps").getBoolean(cap));
        }
        nothingSent();
    }

    @Test
    public void damagedRouteIsBlocked() throws Exception {
        for (String text : new String[] {"", "{", "null", "[]", "{}", "{\"v\":1}", "{\"v\":1,\"config\":{\"mode\":\"Direct\"}}",
            "{\"v\":1,\"config\":{\"mode\":\"tor\"}}", "{\"v\":1,\"config\":{\"mode\":\"tor\",\"port\":0}}",
            "{\"v\":2,\"config\":{\"mode\":\"direct\"}}", "{\"v\":1,\"blocked\":\"no\",\"config\":{\"mode\":\"direct\"}}"}) {
            net.prefs.values.put("route", text);
            RouterCore core = net.restart();
            assertEquals(text, "damaged", state().getString("blocked"));
            for (Action a : everything(core)) rejects("BLOCKED", a);
        }
        net.prefs.unreadable = true;
        rejects("BLOCKED", () -> api(net.restart()));
        assertEquals("damaged", state().getString("blocked"));
        nothingSent();
    }

    @Test
    public void routeSurvivesARestart() throws Exception {
        net.tor();
        net.restart();
        assertEquals("tor", state().getJSONObject("config").getString("mode"));
        net.core().block("retired-instance");
        net.restart();
        assertEquals("retired-instance", state().getString("blocked"));
        rejects("BLOCKED", () -> api(net.core()));
        nothingSent();
    }

    @Test
    public void invalidRouteIsRejectedAndTheOldOneKept() throws Exception {
        net.tor();
        String before = net.core().stateJson();
        for (String base : new String[] {"HTTP://A.ONION", "https://x.i2p", "a.onion", TestNet.ONION.substring(7), "", "garbage",
            "http://instance.example", "https://127.0.0.1", "https://127.1", "https://0x7f.1", "https://[::1]", "https://localhost",
            "https://router.lan", "https://u:p@instance.example", "https://instance.example/?a=b", "https://instance.example/#a",
            "https://instance.example.", "https:/instance.example", "https:\\\\instance.example", "ftp://instance.example",
            "https://inst\nance.example"}) {
            JSONObject c = new JSONObject().put("mode", "instance").put("images", "query").put("base", base);
            rejects("INVALID_ROUTE", () -> net.core().setRoute(c, true));
        }
        for (String c : new String[] {"{}", "{\"mode\":\"\"}", "{\"mode\":\"DIRECT\"}", "{\"mode\":\"tor\",\"port\":70000}",
            "{\"mode\":\"tor\",\"port\":\"9050\"}", "{\"mode\":\"tor\",\"port\":9050.5}",
            "{\"mode\":\"proxy\",\"type\":\"socks4\",\"host\":\"a.example\",\"port\":1}",
            "{\"mode\":\"proxy\",\"type\":\"http\",\"host\":\"http://a.example\",\"port\":1}",
            "{\"mode\":\"proxy\",\"type\":\"http\",\"host\":\"\",\"port\":1}",
            "{\"mode\":\"proxy\",\"type\":\"socks5\",\"host\":\"abc.onion\",\"port\":1}",
            "{\"mode\":\"instance\",\"base\":\"https://instance.example\"}"}) {
            rejects("INVALID_ROUTE", () -> net.core().setRoute(new JSONObject(c), true));
        }
        rejects("INVALID_ROUTE", () -> net.core().setRoute(null, true));
        assertEquals(before, net.core().stateJson());
        nothingSent();
    }

    @Test
    public void routeThatCannotBeStoredIsNotUsed() throws Exception {
        net.tor();
        String before = net.core().stateJson();
        net.prefs.full = true;
        rejects("IO", () -> net.direct());
        assertEquals(before, net.core().stateJson());
    }

    @Test
    public void directAfterTorNeedsConfirmation() throws Exception {
        JSONObject direct = new JSONObject("{\"mode\":\"direct\"}");
        net.core().setRoute(direct, false);
        net.tor();
        rejects("NEEDS_CONFIRM", () -> net.core().setRoute(direct, false));
        assertEquals("NEEDS_CONFIRM", net.core().test(direct).code);
        assertEquals("tor", state().getJSONObject("config").getString("mode"));
        net.core().block("unset");
        rejects("NEEDS_CONFIRM", () -> net.core().setRoute(direct, false));
        net.restart();
        rejects("NEEDS_CONFIRM", () -> net.core().setRoute(direct, false));
        assertEquals("NEEDS_CONFIRM", net.core().test(direct).code);
        nothingSent();
        net.core().setRoute(direct, true);
        assertEquals("direct", state().getJSONObject("config").getString("mode"));
    }

    @Test
    public void offlineIsToldApart() throws Exception {
        net.addresses.put("www.pinterest.com", "");
        RouterCore core = net.direct();
        rejects("IO", () -> api(core));
        net.online = false;
        rejects("OFFLINE", () -> api(core));
    }

    // Targets

    @Test
    public void onlyListedHostsAreContacted() throws Exception {
        for (RouterCore core : new RouterCore[] {net.direct(), net.tor()}) {
            for (String url : new String[] {"https://evil.example/t/pinimg.com.jpg", "http://i.pinimg.com/a.jpg",
                "https://i.pinimg.com.evil.example/a.jpg", "https://evil.example/https://i.pinimg.com/a.jpg",
                "https://i.pinimg.com:444/a.jpg", "https://u@i.pinimg.com/a.jpg", "https://127.0.0.1/a.jpg", "https://i.pinimg.com/a?b",
                "", "i.pinimg.com/a.jpg", "file:///data/a.jpg"}) {
                rejects("NOT_ALLOWED", () -> core.openImage(url));
                rejects("NOT_ALLOWED", () -> core.fetchToFile(url, 100));
                core.prefetch(Collections.singletonList(url));
            }
            String[][] bad = {{"api", "https://www.pinterest.com/"}, {"api", "https://pinterest.com/resource/a"},
                {"api", "https://www.pinterest.com/resource/../login"}, {"api", "http://www.pinterest.com/resource/a"},
                {"api", "https://evil.example/resource/a"}, {"legacy-share", "https://paste.rs/"}, {"legacy-share", "https://paste.rs/a/b"},
                {"legacy-share", "https://paste.rs/a?b"}, {"legacy-share", "https://paste.rs.evil.example/a"},
                {"short-link", "https://pin.it/a/b"}, {"short-link", "https://pin.it/"}, {"other", TestNet.PIN}, {null, TestNet.PIN},
                {"image", TestNet.JPG}, {"api", null}};
            for (String[] b : bad) rejects("NOT_ALLOWED", () -> core.request("1", b[0], b[1]));
            rejects("NOT_ALLOWED", () -> core.mediaCalls().newCall(new Request.Builder().url("https://evil.example/a.mp4").build()).execute());
            rejects("NOT_ON_ROUTE", () -> core.request("1", "instance-search", "https://instance.example/search.php"));
        }
        nothingSent();
    }

    @Test
    public void instanceRouteContactsTheInstanceOnly() throws Exception {
        RouterCore core = net.instance("https://instance.example");
        rejects("NOT_ON_ROUTE", () -> api(core));
        rejects("NOT_ON_ROUTE", () -> core.request("1", "legacy-share", "https://paste.rs/abc"));
        rejects("NOT_ON_ROUTE", () -> core.request("1", "short-link", "https://pin.it/abc"));
        rejects("NOT_ON_ROUTE", core::mediaCalls);
        rejects("NOT_ON_ROUTE", () -> core.fetchToFile(TestNet.MP4, 100));
        rejects("NOT_ALLOWED", () -> core.openImage("https://evil.example/t/pinimg.com.jpg"));
        rejects("NOT_ALLOWED", () -> core.request("1", "instance-search", "https://evil.example/search.php"));
        rejects("NOT_ALLOWED", () -> core.request("1", "instance-search", "http://instance.example/search.php"));
        rejects("NOT_ALLOWED", () -> core.request("1", "instance-search", "https://instance.example:8443/search.php"));
        nothingSent();
        net.web.enqueue(TestNet.picture());
        core.openImage(TestNet.JPG).close();
        RecordedRequest r = net.web.takeRequest();
        String authority = r.getHeader(":authority");
        assertEquals("instance.example", authority != null ? authority : r.getHeader("Host"));
        assertEquals("/image_proxy.php", r.getRequestUrl().encodedPath());
        assertEquals(TestNet.JPG, r.getRequestUrl().queryParameter("url"));
        assertEquals(Collections.singletonList("instance.example"), net.lookups);
    }

    @Test
    public void pathStyleInstanceAddress() throws Exception {
        RouterCore core = net.route("{\"mode\":\"instance\",\"images\":\"path\",\"base\":\"https://instance.example/sub/\"}");
        net.web.enqueue(TestNet.picture());
        core.openImage(TestNet.JPG).close();
        assertEquals("/sub/i.pinimg.com/736x/aa/bb/cc.jpg", net.web.takeRequest().getPath());
        rejects("NOT_ALLOWED", () -> core.request("1", "instance-search", "https://instance.example/subother/search.php"));
        assertEquals("https://instance.example/sub", state().getJSONObject("config").getString("base"));
    }

    @Test
    public void namesPointingIntoTheHomeNetworkAreRefused() throws Exception {
        for (String address : new String[] {"127.0.0.1", "10.0.0.1", "192.168.1.1", "172.16.0.1", "169.254.1.1", "100.64.0.1", "0.0.0.0",
            "::1", "fd00::1", "fe80::1", "64:ff9b::c0a8:101"}) {
            net.addresses.put("instance.example", address);
            net.addresses.put("www.pinterest.com", address);
            rejects("NOT_ALLOWED", () -> net.instance("https://instance.example").openImage(TestNet.JPG));
            rejects("NOT_ALLOWED", () -> api(net.direct()));
        }
        assertEquals(Collections.emptyList(), net.connections);
    }

    @Test
    public void redirectsToForeignOrPrivateHostsAreRefused() throws Exception {
        for (RouterCore core : new RouterCore[] {net.direct(), net.tor(), net.instance("https://instance.example")}) {
            for (String to : new String[] {"https://evil.example/a.jpg", "https://192.168.1.1/a.jpg", "http://i.pinimg.com/b.jpg",
                "https://localhost/a.jpg", "file:///a.jpg", "http://instance.example/a.jpg"}) {
                net.web.enqueue(new MockResponse().setResponseCode(302).setHeader("Location", to));
                int before = net.web.getRequestCount();
                try {
                    core.openImage(TestNet.JPG);
                    fail(to);
                } catch (RouteException e) {
                    assertTrue(e.code, e.code.equals("NOT_ALLOWED") || e.code.equals("BAD_CONTENT"));
                }
                assertEquals(before + 1, net.web.getRequestCount());
            }
        }
        assertFalse(net.lookups.contains("evil.example"));
        assertFalse(net.socks.targets.toString().contains("evil"));
        Set<String> to = new TreeSet<>(net.connections);
        assertEquals(new TreeSet<>(Collections.singletonList("151.101.0.84:443")), to);
    }

    @Test
    public void playerRedirectsAreCheckedToo() throws Exception {
        RouterCore core = net.direct();
        net.web.enqueue(new MockResponse().setResponseCode(302).setHeader("Location", "https://evil.example/a.mp4"));
        rejects("NOT_ALLOWED", () -> core.mediaCalls().newCall(new Request.Builder().url(TestNet.MP4).build()).execute());
        assertEquals(1, net.web.getRequestCount());
        assertFalse(net.lookups.contains("evil.example"));
    }

    @Test
    public void threeRedirectsAreFollowedAndNotFour() throws Exception {
        RouterCore core = net.direct();
        for (int i = 0; i < 3; i++) net.web.enqueue(new MockResponse().setResponseCode(302).setHeader("Location", "/resource/" + i));
        net.web.enqueue(new MockResponse().setBody("end"));
        assertEquals("end", api(core).body);
        for (int i = 0; i < 4; i++) net.web.enqueue(new MockResponse().setResponseCode(302).setHeader("Location", "/resource/" + i));
        rejects("BAD_CONTENT", () -> api(core));
        assertEquals(8, net.web.getRequestCount());
    }

    @Test
    public void shortLinkIsNotFollowed() throws Exception {
        net.web.enqueue(new MockResponse().setResponseCode(301).setHeader("Location", "https://evil.example/x"));
        RouterCore.Reply r = net.direct().request("1", "short-link", "https://pin.it/abc");
        assertEquals(301, r.status);
        assertEquals("https://evil.example/x", r.location);
        assertEquals(1, net.web.getRequestCount());
    }

    // What is sent

    private static TreeSet<String> sent(RecordedRequest r) {
        TreeSet<String> out = new TreeSet<>();
        Headers h = r.getHeaders();
        for (int i = 0; i < h.size(); i++) {
            String name = h.name(i).toLowerCase(java.util.Locale.ROOT);
            // Request line and connection handling, in either HTTP version.
            if (name.startsWith(":") || name.equals("host") || name.equals("connection")) continue;
            out.add(name + ": " + h.value(i));
        }
        return out;
    }

    @Test
    public void headersAreExact() throws Exception {
        RouterCore core = net.direct();
        String agent = "user-agent: " + Transport.USER_AGENT;
        assertTrue(agent.contains("Windows NT"));
        net.web.enqueue(new MockResponse().setBody("{}"));
        api(core);
        assertEquals(new TreeSet<>(Arrays.asList(agent, "accept-encoding: gzip", "x-pinterest-pws-handler: www/search/[scope].js")),
            sent(net.web.takeRequest()));
        net.web.enqueue(TestNet.picture());
        core.openImage(TestNet.JPG).close();
        assertEquals(new TreeSet<>(Arrays.asList(agent, "accept-encoding: gzip")), sent(net.web.takeRequest()));
        net.web.enqueue(new MockResponse().setBody("x"));
        core.request("1", "legacy-share", "https://paste.rs/abc");
        assertEquals(new TreeSet<>(Arrays.asList(agent, "accept-encoding: gzip")), sent(net.web.takeRequest()));
        net.web.enqueue(new MockResponse().setBody("x"));
        core.mediaCalls().newCall(new Request.Builder().url(TestNet.MP4).header("Range", "bytes=5-").header("Referer", "https://a.b/")
            .header("Icy-MetaData", "1").header("Cookie", "a=b").header("User-Agent", "Pinfold").header("Accept-Encoding", "identity")
            .build()).execute().close();
        assertEquals(new TreeSet<>(Arrays.asList(agent, "accept-encoding: identity", "range: bytes=5-")), sent(net.web.takeRequest()));
    }

    @Test
    public void cookiesAreNeverSentBack() throws Exception {
        java.net.CookieHandler old = java.net.CookieHandler.getDefault();
        java.net.CookieHandler.setDefault(new java.net.CookieManager(null, java.net.CookiePolicy.ACCEPT_ALL));
        try {
            RouterCore core = net.direct();
            for (int i = 0; i < 3; i++) {
                net.web.enqueue(new MockResponse().setHeader("Set-Cookie", "_pinterest_sess=x; Max-Age=99999; Path=/").setBody("{}"));
                api(core);
                assertNull(net.web.takeRequest().getHeader("Cookie"));
            }
        } finally {
            java.net.CookieHandler.setDefault(old);
        }
    }

    // What is accepted

    @Test
    public void webPagesAreNotPictures() throws Exception {
        RouterCore core = net.direct();
        net.web.enqueue(html(200));
        rejects("BAD_CONTENT", () -> core.openImage(TestNet.JPG));
        net.web.enqueue(html(200).setHeader("Content-Type", "image/jpeg"));
        rejects("BAD_CONTENT", () -> core.openImage(TestNet.JPG));
        net.web.enqueue(TestNet.picture().setHeader("Content-Type", "text/html"));
        rejects("BAD_CONTENT", () -> core.openImage(TestNet.JPG));
        net.web.enqueue(new MockResponse().setHeader("Content-Type", "image/svg+xml").setBody("<svg onload='x'/>"));
        rejects("BAD_CONTENT", () -> core.openImage(TestNet.JPG));
        for (int status : new int[] {403, 404, 429, 500}) {
            net.web.enqueue(html(status));
            try (ImageReply r = core.openImage(TestNet.JPG)) {
                assertEquals(status, r.status);
                assertEquals(0, TestNet.readAll(r.body).length);
            }
            net.web.enqueue(html(status));
            rejects("BAD_CONTENT", () -> core.fetchToFile(TestNet.JPG, 1000));
        }
        // None of these was kept in the cache.
        net.web.enqueue(TestNet.picture());
        try (ImageReply r = core.openImage(TestNet.JPG)) {
            assertEquals(200, r.status);
            assertEquals("image/jpeg", r.mime);
        }
        assertFilesGone();
    }

    private void assertFilesGone() {
        String[] left = new File(net.dir, "tmp").list();
        assertEquals(0, left == null ? 0 : left.length);
    }

    @Test
    public void sizesAreLimited() throws Exception {
        RouterCore core = net.direct();
        net.web.enqueue(TestNet.picture());
        rejects("TOO_LARGE", () -> core.fetchToFile(TestNet.JPG, 1999));
        net.web.enqueue(TestNet.picture().setChunkedBody(new Buffer().write(TestNet.JPEG), 100));
        rejects("TOO_LARGE", () -> core.fetchToFile("https://i.pinimg.com/chunked.jpg", 1999));
        Buffer zipped = new Buffer();
        try (java.util.zip.GZIPOutputStream z = new java.util.zip.GZIPOutputStream(zipped.outputStream())) {
            z.write(new byte[(8 << 20) + 1]);
        }
        net.web.enqueue(new MockResponse().setHeader("Content-Encoding", "gzip").setBody(zipped));
        rejects("TOO_LARGE", () -> api(core));
        assertFilesGone();
        net.web.enqueue(TestNet.picture());
        Fetched f = core.fetchToFile("https://i.pinimg.com/fits.jpg", 2000);
        assertEquals("image/jpeg jpg 2000", f.mime + " " + f.ext + " " + f.file.length());
        assertTrue(f.file.delete());
    }

    @Test
    public void certificateOfAnotherHostIsRefused() throws Exception {
        RouterCore core = net.instance("https://other.example");
        net.web.enqueue(new MockResponse().setBody("x"));
        rejects("TLS", () -> core.request("1", "instance-search", "https://other.example/search.php"));
        assertEquals(0, net.web.getRequestCount());
    }

    @Test
    public void slowAnswerIsATimeout() throws Exception {
        net.env.timeoutMs = 300;
        net.web.enqueue(new MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE));
        rejects("TIMEOUT", () -> api(net.direct()));
        // A trickle never trips the read timeout, only the limit for the whole call.
        net.web.enqueue(new MockResponse().setBody("x".repeat(1000)).throttleBody(1, 100, TimeUnit.MILLISECONDS));
        rejects("TIMEOUT", () -> api(net.direct()));
    }

    // Changing the route

    private static String codeOf(CompletableFuture<?> f) throws Exception {
        try {
            f.get(10, TimeUnit.SECONDS);
            return "none";
        } catch (java.util.concurrent.ExecutionException e) {
            Throwable t = e.getCause();
            return t instanceof RouteException ? ((RouteException) t).code : t.toString();
        }
    }

    private static CompletableFuture<Void> async(Action a) {
        CompletableFuture<Void> f = new CompletableFuture<>();
        new Thread(() -> {
            try {
                a.run();
                f.complete(null);
            } catch (Throwable t) {
                f.completeExceptionally(t);
            }
        }).start();
        return f;
    }

    @Test
    public void switchingRouteCancelsEverythingRunning() throws Exception {
        RouterCore core = net.direct();
        net.web.setDispatcher(new Dispatcher() {
            @Override
            public MockResponse dispatch(RecordedRequest r) {
                if (r.getPath().endsWith(".mp4")) {
                    return new MockResponse().setHeader("Content-Type", "video/mp4").setBody("x".repeat(100_000))
                        .throttleBody(1000, 200, TimeUnit.MILLISECONDS);
                }
                if (r.getPath().endsWith("slow.jpg")) return TestNet.picture().throttleBody(1000, 5, TimeUnit.SECONDS);
                return new MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE);
            }
        });
        CompletableFuture<Void> search = async(() -> api(core));
        CompletableFuture<Void> picture = async(() -> core.openImage(TestNet.JPG));
        CompletableFuture<Void> file = async(() -> core.fetchToFile("https://i.pinimg.com/slow.jpg", 1 << 20));
        okhttp3.Call.Factory player = core.mediaCalls();
        Response playing = player.newCall(new Request.Builder().url(TestNet.MP4).build()).execute();
        InputStream film = playing.body().byteStream();
        assertEquals('x', film.read());
        for (int i = 0; i < 4; i++) net.web.takeRequest();
        int epoch = state().getInt("epoch");
        net.tor();
        assertEquals(epoch + 1, state().getInt("epoch"));
        assertEquals("CANCELLED", codeOf(search));
        assertEquals("CANCELLED", codeOf(picture));
        assertEquals("CANCELLED", codeOf(file));
        rejects("CANCELLED", () -> TestNet.readAll(film));
        // A player opened on the old route cannot keep using it.
        int before = net.connections.size();
        rejects("CANCELLED", () -> player.newCall(new Request.Builder().url(TestNet.MP4).build()).execute());
        assertEquals(before, net.connections.size());
        assertFilesGone();
    }

    @Test
    public void oneRequestCanBeCancelled() throws Exception {
        RouterCore core = net.direct();
        net.web.enqueue(new MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE));
        CompletableFuture<Void> running = async(() -> core.request("a", "api", TestNet.PIN));
        net.web.takeRequest();
        core.cancel("other");
        core.cancel("a");
        assertEquals("CANCELLED", codeOf(running));
        Flight waiting = core.begin("b");
        core.cancel("b");
        rejects("CANCELLED", () -> core.run("b", waiting, "api", TestNet.PIN));
        assertEquals(1, net.web.getRequestCount());
    }

    // Test button

    @Test
    public void testUsesTheGivenRouteWithoutSwitching() throws Exception {
        net.direct();
        String before = net.core().stateJson();
        net.web.enqueue(new MockResponse().setBody("{\"resource_response\":{}}"));
        JSONObject tor = new JSONObject("{\"mode\":\"tor\",\"port\":" + net.socks.port() + "}");
        assertNull(net.core().test(tor).code);
        assertEquals(1, net.socks.targets.size());
        nothingOutsideSocks();
        net.web.enqueue(html(200));
        assertEquals("BAD_CONTENT", net.core().test(tor).code);
        net.web.enqueue(html(403));
        assertEquals("BAD_CONTENT", net.core().test(tor).code);
        assertEquals("INVALID_ROUTE", net.core().test(new JSONObject()).code);
        JSONObject instance = new JSONObject().put("mode", "instance").put("images", "query").put("base", TestNet.ONION);
        net.plain.enqueue(new MockResponse().setBody("<div class=\"img-container\">"));
        assertNull(net.core().test(instance).code);
        net.plain.enqueue(new MockResponse().setBody("<html>checking your browser</html>"));
        assertEquals("BAD_CONTENT", net.core().test(instance).code);
        net.socks.close();
        assertEquals("ROUTE_DOWN", net.core().test(tor).code);
        assertEquals(before, net.core().stateJson());
        nothingOutsideSocks();
    }

    // Picture cache

    private int files() {
        String[] names = new File(net.dir, "img").list((d, n) -> n.endsWith(".1"));
        return names == null ? 0 : names.length;
    }

    @Test
    public void cacheHoldsPicturesOnlyAndIsEmptiedAtStart() throws Exception {
        RouterCore core = net.direct();
        net.web.enqueue(new MockResponse().setHeader("Cache-Control", "max-age=9999").setBody("{}"));
        api(core);
        assertEquals(0, files());
        net.web.enqueue(TestNet.picture().setHeader("Cache-Control", "no-store"));
        core.prefetch(Collections.singletonList(TestNet.JPG));
        assertEquals(1, files());
        assertTrue(core.cacheBytes() > 2000);
        try (ImageReply r = core.openImage(TestNet.JPG)) {
            assertArrayEquals(TestNet.JPEG, TestNet.readAll(r.body));
        }
        assertEquals(2, net.web.getRequestCount());
        // Blocked means blocked, also for stored pictures.
        core.block("unset");
        rejects("BLOCKED", () -> core.openImage(TestNet.JPG));

        core.setCache(null, false);
        net.restart();
        assertEquals(1, files());
        net.core().setCache(null, true);
        net.restart();
        assertEquals(0, files());
        while (net.dir.list((d, n) -> n.startsWith("old-")).length > 0) Thread.sleep(20);
    }

    @Test
    public void routeListenerHearsEveryChange() throws Exception {
        List<String> heard = new java.util.ArrayList<>();
        java.util.function.Consumer<String> first = heard::add;
        java.util.function.Consumer<String> second = heard::add;
        net.core().onChange(first);
        net.tor();
        assertEquals(Collections.singletonList(net.core().stateJson()), heard);
        net.core().onChange(second);
        net.core().offChange(first);
        net.core().block("unset");
        assertEquals("unset", new JSONObject(heard.get(1)).getString("blocked"));
    }

    @Test
    public void cacheCanBeClearedAndResized() throws Exception {
        RouterCore core = net.direct();
        net.web.enqueue(TestNet.picture());
        core.prefetch(Collections.singletonList(TestNet.JPG));
        core.clearCache();
        assertEquals(0, core.cacheBytes());
        assertEquals(0, files());
        core.setCache(0L, null);
        assertEquals(0, core.cacheMax());
        net.web.enqueue(TestNet.picture());
        core.prefetch(Collections.singletonList(TestNet.JPG));
        assertEquals(0, files());
        core.setCache(50L << 20, null);
        net.web.enqueue(TestNet.picture());
        core.prefetch(Collections.singletonList(TestNet.JPG));
        assertEquals(1, files());
        net.restart();
        assertEquals(50L << 20, net.core().cacheMax());
        rejects("IO", () -> net.core().setCache(-1L, null));
    }

    @Test
    public void leftoverTemporaryFilesAreDeletedAtStart() throws Exception {
        File old = new File(net.dir, "tmp/left.jpg");
        assertTrue(old.getParentFile().mkdirs());
        assertTrue(old.createNewFile());
        net.core();
        assertFalse(old.exists());
    }
}
