package com.deutsia.pinfold.net;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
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
import java.util.concurrent.atomic.AtomicInteger;

import okhttp3.Headers;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.mockwebserver.Dispatcher;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.RecordedRequest;
import okhttp3.mockwebserver.SocketPolicy;
import okio.Buffer;

public class RouterLeakTest {
    private static final String SHORTENER = "https://api.pinterest.com/url_shortener/abc/redirect/";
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

    private RouterCore.Reply search(RouterCore core) throws IOException {
        return core.request("1", "instance-search", TestNet.ONION + "/search.php?q=x");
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

    /** What an instance can do. The rest must be refused before anything is sent. */
    private void allFailOnOnion(RouterCore core) throws Exception {
        rejects("ROUTE_DOWN", () -> search(core));
        rejects("ROUTE_DOWN", () -> core.openImage(TestNet.JPG));
        rejects("ROUTE_DOWN", () -> core.fetchToFile(TestNet.JPG, 1 << 20));
        rejects("NOT_ON_ROUTE", () -> api(core));
        rejects("NOT_ON_ROUTE", () -> core.request("2", "legacy-share", "https://paste.rs/abc"));
        rejects("NOT_ON_ROUTE", () -> core.request("3", "short-link", "https://pin.it/abc"));
        rejects("NOT_ON_ROUTE", () -> core.fetchToFile(TestNet.MP4, 1 << 20));
        rejects("NOT_ON_ROUTE", core::mediaCalls);
    }

    // Transport

    @Test
    public void i2pInstanceGoesToTheLocalHttpProxyOnly() throws Exception {
        try (TestNet i2p = new TestNet()) {
            net.env.i2pPort = i2p.plain.getPort();
            i2p.plain.enqueue(new MockResponse().setBody("page"));
            RouterCore core = net.instance("http://name.i2p");
            assertEquals("page", core.request("1", "instance-search", "http://name.i2p/search.php?q=x").body);
            assertEquals("GET http://name.i2p/search.php?q=x HTTP/1.1", i2p.plain.takeRequest().getRequestLine());
            assertEquals(Collections.emptyList(), net.lookups);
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
    public void torUserNameIsRandomAndNewEachTime() throws Exception {
        net.plain.enqueue(new MockResponse());
        net.plain.enqueue(new MockResponse());
        search(net.onion());
        search(net.onion());
        assertEquals(2, net.socks.users.size());
        assertNotEquals(net.socks.users.get(0), net.socks.users.get(1));
        assertTrue(net.socks.users.get(0).length() >= 16);
    }

    // Failing closed

    @Test
    public void stoppedTorAppMeansRouteDownAndNoOtherConnection() throws Exception {
        RouterCore core = net.onion();
        net.socks.close();
        allFailOnOnion(core);
        core.prefetch(Collections.singletonList(TestNet.JPG)).run();
        nothingSent();
    }

    @Test
    public void socksDyingLaterStillNeverFallsBack() throws Exception {
        RouterCore core = net.onion();
        net.plain.enqueue(new MockResponse().setBody("page"));
        search(core);
        net.socks.close();
        rejects("ROUTE_DOWN", () -> search(core));
        nothingOutsideSocks();
        assertEquals(1, net.plain.getRequestCount());
        assertEquals(0, net.web.getRequestCount());
    }

    @Test
    public void socksRefusalAndSilenceAreRouteDown() throws Exception {
        net.env.timeoutMs = 400;
        RouterCore core = net.onion();
        net.socks.reply = 1;
        rejects("ROUTE_DOWN", () -> search(core));
        net.socks.silent = true;
        rejects("ROUTE_DOWN", () -> search(core));
        nothingOutsideSocks();
        assertEquals(0, net.plain.getRequestCount());
        assertEquals(0, net.web.getRequestCount());
    }

    @Test
    public void stoppedI2pAppMeansRouteDownAndNoOtherConnection() throws Exception {
        net.env.i2pPort = 1;
        RouterCore core = net.instance("http://name.i2p");
        rejects("ROUTE_DOWN", () -> core.request("1", "instance-search", "http://name.i2p/search.php?q=x"));
        rejects("ROUTE_DOWN", () -> core.openImage(TestNet.JPG));
        rejects("NOT_ON_ROUTE", () -> api(core));
        assertEquals(new TreeSet<>(Collections.singletonList("127.0.0.1:1")), new TreeSet<>(net.connections));
        assertEquals(Collections.emptyList(), net.lookups);
        assertEquals(0, net.web.getRequestCount());
    }

    @Test
    public void silentInstanceOnTheOpenWebIsRouteDownToo() throws Exception {
        net.addresses.put("instance.example", "");
        RouterCore core = net.instance("https://instance.example");
        rejects("ROUTE_DOWN", () -> core.openImage(TestNet.JPG));
        assertEquals(Collections.singletonList("instance.example"), net.lookups);
        assertEquals(Collections.emptyList(), net.connections);
    }

    @Test
    public void missingChoiceIsBlocked() throws Exception {
        for (Action a : everything(net.core())) rejects("BLOCKED", a);
        net.core().prefetch(Collections.singletonList(TestNet.JPG)).run();
        assertEquals("unset", state().getString("blocked"));
        assertTrue(state().isNull("config"));
        for (String cap : new String[] {"search", "browse", "images", "video"}) {
            assertFalse(cap, state().getJSONObject("caps").getBoolean(cap));
        }
        nothingSent();
    }

    @Test
    public void damagedChoiceIsBlocked() throws Exception {
        for (String text : new String[] {"", "{", "null", "[]", "{}", "{\"v\":1}", "{\"v\":1,\"config\":{\"mode\":\"Direct\"}}",
            "{\"v\":1,\"config\":{\"mode\":\"instance\"}}", "{\"v\":1,\"config\":{\"mode\":\"instance\",\"base\":\"http://a.example\"}}",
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
    public void torAndProxyOfTheFirstPreviewStayBlockedUntilTheUserChooses() throws Exception {
        for (String config : new String[] {"{\"mode\":\"tor\",\"port\":9050}",
            "{\"mode\":\"proxy\",\"type\":\"socks5\",\"host\":\"127.0.0.1\",\"port\":1080}",
            "{\"mode\":\"proxy\",\"type\":\"http\",\"host\":\"proxy.example\",\"port\":8080}"}) {
            net.prefs.values.put("route", "{\"v\":1,\"config\":" + config + "}");
            RouterCore core = net.restart();
            assertEquals("damaged", state().getString("blocked"));
            assertTrue(state().isNull("config"));
            for (Action a : everything(core)) rejects("BLOCKED", a);
            rejects("INVALID_ROUTE", () -> core.setRoute(new JSONObject(config), true));
            rejects("NEEDS_CONFIRM", () -> core.setRoute(TestNet.DIRECT, false));
            rejects("NEEDS_CONFIRM", () -> core.setRoute(TestNet.config("https://instance.example"), false));
        }
        nothingSent();
        net.core().setRoute(TestNet.config(TestNet.ONION), false);
        assertEquals("instance", state().getJSONObject("config").getString("mode"));
    }

    @Test
    public void instanceSurvivesARestart() throws Exception {
        net.onion();
        net.restart();
        assertEquals(TestNet.ONION, state().getJSONObject("config").getString("base"));
        net.core().block("retired-instance");
        net.restart();
        assertEquals("retired-instance", state().getString("blocked"));
        rejects("BLOCKED", () -> api(net.core()));
        nothingSent();
    }

    @Test
    public void invalidAddressIsRejectedAndTheOldOneKept() throws Exception {
        net.onion();
        String before = net.core().stateJson();
        for (String base : new String[] {"HTTP://A.ONION", "https://x.i2p", "a.onion", TestNet.ONION.substring(7), "", "garbage",
            "http://instance.example", "https://127.0.0.1", "https://127.1", "https://0x7f.1", "https://[::1]", "https://localhost",
            "https://router.lan", "https://u:p@instance.example", "https://instance.example/?a=b", "https://instance.example/#a",
            "https://instance.example.", "https:/instance.example", "https:\\\\instance.example", "ftp://instance.example",
            "https://inst\nance.example"}) {
            rejects("INVALID_ROUTE", () -> net.core().setRoute(TestNet.config(base), true));
        }
        for (String c : new String[] {"{}", "{\"mode\":\"\"}", "{\"mode\":\"DIRECT\"}", "{\"mode\":\"instance\"}",
            "{\"mode\":\"instance\",\"base\":1}",
            "{\"mode\":\"instance\",\"images\":\"other\",\"base\":\"https://instance.example\"}"}) {
            rejects("INVALID_ROUTE", () -> net.core().setRoute(new JSONObject(c), true));
        }
        rejects("INVALID_ROUTE", () -> net.core().setRoute(null, true));
        assertEquals(before, net.core().stateJson());
        nothingSent();
    }

    @Test
    public void choiceThatCannotBeStoredIsNotUsed() throws Exception {
        net.onion();
        String before = net.core().stateJson();
        net.prefs.full = true;
        rejects("IO", () -> net.direct());
        assertEquals(before, net.core().stateJson());
    }

    @Test
    public void hidingLessThanBeforeNeedsConfirmation() throws Exception {
        JSONObject open = TestNet.config("https://instance.example");
        net.core().setRoute(TestNet.DIRECT, false);
        net.core().setRoute(open, false);
        net.core().setRoute(TestNet.config("https://other.example"), false);
        rejects("NEEDS_CONFIRM", () -> net.core().setRoute(TestNet.DIRECT, false));
        net.core().setRoute(TestNet.config(TestNet.ONION), false);
        net.core().setRoute(TestNet.config("http://name.i2p"), false);
        for (int i = 0; i < 2; i++) {
            for (JSONObject less : new JSONObject[] {TestNet.DIRECT, open}) {
                rejects("NEEDS_CONFIRM", () -> net.core().setRoute(less, false));
            }
            assertEquals("NEEDS_CONFIRM", net.core().test(open, false).code);
            // Neither blocking nor a restart makes it forget.
            net.core().block("unset");
            net.restart();
        }
        nothingSent();
        net.core().setRoute(open, true);
        rejects("NEEDS_CONFIRM", () -> net.core().setRoute(TestNet.DIRECT, false));
        net.core().setRoute(TestNet.DIRECT, true);
        assertEquals("direct", state().getJSONObject("config").getString("mode"));
    }

    @Test
    public void afterARetiredInstanceAnotherOneNeedsNoConfirmation() throws Exception {
        net.core().block("retired-instance");
        rejects("NEEDS_CONFIRM", () -> net.core().setRoute(TestNet.DIRECT, false));
        net.core().setRoute(TestNet.config("https://instance.example"), false);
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
        RouterCore core = net.direct();
        for (String url : new String[] {"https://evil.example/t/pinimg.com.jpg", "http://i.pinimg.com/a.jpg",
            "https://i.pinimg.com.evil.example/a.jpg", "https://evil.example/https://i.pinimg.com/a.jpg",
            "https://i.pinimg.com:444/a.jpg", "https://u@i.pinimg.com/a.jpg", "https://127.0.0.1/a.jpg", "https://i.pinimg.com/a?b",
            "", "i.pinimg.com/a.jpg", "file:///data/a.jpg"}) {
            rejects("NOT_ALLOWED", () -> core.openImage(url));
            rejects("NOT_ALLOWED", () -> core.fetchToFile(url, 100));
            core.prefetch(Collections.singletonList(url)).run();
        }
        String[][] bad = {{"api", "https://www.pinterest.com/"}, {"api", "https://pinterest.com/resource/a"},
            {"api", "https://www.pinterest.com/resource/../login"}, {"api", "http://www.pinterest.com/resource/a"},
            {"api", "https://evil.example/resource/a"}, {"legacy-share", "https://paste.rs/"}, {"legacy-share", "https://paste.rs/a/b"},
            {"legacy-share", "https://paste.rs/a?b"}, {"legacy-share", "https://paste.rs.evil.example/a"},
            {"short-link", "https://pin.it/a/b"}, {"short-link", "https://pin.it/"},
            {"short-link", "https://api.pinterest.com/"}, {"short-link", "https://api.pinterest.com/v3/users/me/"},
            {"short-link", "https://api.pinterest.com/url_shortener/abc/redirect/x"},
            {"short-link", "https://api.pinterest.com/url_shortener/abc/redirect/?a=b"},
            {"short-link", "https://api.pinterest.com/url_shortener/../redirect/"},
            {"short-link", "http://api.pinterest.com/url_shortener/abc/redirect/"},
            {"short-link", "https://www.pinterest.com/pin/1/"},
            {"api", "https://api.pinterest.com/url_shortener/abc/redirect/"}, {"other", TestNet.PIN}, {null, TestNet.PIN},
            {"image", TestNet.JPG}, {"api", null}};
        for (String[] b : bad) rejects("NOT_ALLOWED", () -> core.request("1", b[0], b[1]));
        rejects("NOT_ALLOWED", () -> core.mediaCalls().newCall(new Request.Builder().url("https://evil.example/a.mp4").build()).execute());
        rejects("NOT_ON_ROUTE", () -> core.request("1", "instance-search", "https://instance.example/search.php"));
        nothingSent();
    }

    @Test
    public void onlyTheInstanceIsContactedWhileOneIsOn() throws Exception {
        RouterCore core = net.instance("https://instance.example");
        rejects("NOT_ON_ROUTE", () -> api(core));
        rejects("NOT_ON_ROUTE", () -> core.request("1", "legacy-share", "https://paste.rs/abc"));
        rejects("NOT_ON_ROUTE", () -> core.request("1", "short-link", "https://pin.it/abc"));
        rejects("NOT_ON_ROUTE", () -> core.request("1", "short-link", SHORTENER));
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
    public void picturesThatWaitToBeFetchedAheadDoNotGoToTheNextConnection() throws Exception {
        List<String> urls = Collections.singletonList(TestNet.JPG);
        Runnable throughTheInstance = net.instance("https://instance.example").prefetch(urls);
        Runnable direct = net.direct().prefetch(urls);
        throughTheInstance.run();
        RouterCore core = net.instance("https://other.example");
        throughTheInstance.run();
        direct.run();
        nothingSent();
        net.web.enqueue(TestNet.picture());
        core.prefetch(urls).run();
        assertEquals(Collections.singletonList("other.example"), net.lookups);
    }

    @Test
    public void pathStyleInstanceAddress() throws Exception {
        RouterCore core = net.core();
        core.setRoute(TestNet.config("https://instance.example/sub/").put("images", "path"), false);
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
        for (RouterCore core : new RouterCore[] {net.direct(), net.instance("https://instance.example")}) {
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
        Set<String> to = new TreeSet<>(net.connections);
        assertEquals(new TreeSet<>(Collections.singletonList("151.101.0.84:443")), to);
        RouterCore onion = net.onion();
        net.plain.enqueue(new MockResponse().setResponseCode(302).setHeader("Location", "https://evil.example/a.jpg"));
        rejects("NOT_ALLOWED", () -> onion.openImage(TestNet.JPG));
        assertEquals(1, net.socks.targets.size());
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

    @Test
    public void shortenerIsAskedButNotFollowed() throws Exception {
        net.web.enqueue(new MockResponse().setResponseCode(302).setHeader("Set-Cookie", "a=b")
            .setHeader("Location", "https://www.pinterest.com/pin/1/sent/?invite_code=x&sender=2"));
        RouterCore.Reply r = net.direct().request("1", "short-link", SHORTENER);
        assertEquals(302, r.status);
        assertEquals("https://www.pinterest.com/pin/1/sent/?invite_code=x&sender=2", r.location);
        assertEquals(1, net.web.getRequestCount());
        assertNull(net.web.takeRequest().getHeader("Cookie"));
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
    public void onlyASharedCollectionIsEverSent() throws Exception {
        RouterCore core = net.direct();
        String address = "https://pinfold.deutsia.com/s/" + "A".repeat(22);
        net.web.enqueue(new MockResponse().setResponseCode(201));
        assertEquals(201, core.run("1", core.begin("1"), "share", address, "secret").status);
        okhttp3.mockwebserver.RecordedRequest r = net.web.takeRequest();
        assertEquals("PUT secret", r.getMethod() + " " + r.getBody().readUtf8());
        assertEquals(null, r.getHeader("Cookie"));
        net.web.enqueue(new MockResponse().setBody("kept"));
        assertEquals("kept", core.request("2", "share", address).body);
        assertEquals("GET", net.web.takeRequest().getMethod());
        rejects("NOT_ALLOWED", () -> core.run("3", core.begin("3"), "api", TestNet.PIN, "secret"));
        for (String bad : new String[] {address + "A", address + "?a", "https://deutsia.com/s/" + "A".repeat(22), "https://pinfold.deutsia.com/"})
            rejects("NOT_ALLOWED", () -> core.request("4", "share", bad));
        assertEquals(3, net.web.getRequestCount() + 1);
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
            rejects(status == 429 ? "TOO_MANY" : status == 500 ? "SERVER_ERROR" : "BAD_CONTENT", () -> core.fetchToFile(TestNet.JPG, 1000));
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
        net.web.enqueue(zipped(new byte[(8 << 20) + 1]));
        rejects("TOO_LARGE", () -> api(core));
        assertFilesGone();
        net.web.enqueue(TestNet.picture());
        Fetched f = core.fetchToFile("https://i.pinimg.com/fits.jpg", 2000);
        assertEquals("image/jpeg jpg 2000", f.mime + " " + f.ext + " " + f.file.length());
        assertTrue(f.file.delete());
    }

    private static MockResponse zipped(byte[] body) throws IOException {
        Buffer zipped = new Buffer();
        try (java.util.zip.GZIPOutputStream z = new java.util.zip.GZIPOutputStream(zipped.outputStream())) {
            z.write(body);
        }
        return new MockResponse().setHeader("Content-Encoding", "gzip").setBody(zipped);
    }

    /** Several of these at once, each written as six characters for the page, used up the memory of the app. */
    @Test
    public void anInstanceCannotFillTheMemoryWithControlCharacters() throws Exception {
        RouterCore core = net.onion();
        byte[] body = new byte[1 << 20];
        Arrays.fill(body, (byte) 1);
        net.plain.enqueue(zipped(body));
        assertEquals(" ".repeat(1 << 20), search(core).body);
        net.plain.enqueue(zipped(new byte[(1 << 20) + 1]));
        rejects("TOO_LARGE", () -> search(core));
        net.plain.enqueue(new MockResponse().setBody("<p>a\tb\r\nc\u0000d\u001fé 😀</p>"));
        assertEquals("<p>a\tb\r\nc d é 😀</p>", search(core).body);
    }

    /** Whoever asked can then tell that the storage is full. */
    @Test
    public void aDownloadThatCannotBeWrittenSaysWhy() throws Exception {
        RouterCore core = net.direct();
        assertTrue(new File(net.dir, "tmp").createNewFile());
        net.web.enqueue(TestNet.picture());
        RouteException e = assertThrows(RouteException.class, () -> core.fetchToFile(TestNet.JPG, 1 << 20));
        assertEquals("IO", e.code);
        assertTrue(String.valueOf(e.getCause()), e.getCause() instanceof java.nio.file.FileSystemException);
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

    @Test
    public void aSharedCollectionMayTakeLongerAsLongAsItMoves() throws Exception {
        net.env.timeoutMs = 300;
        RouterCore core = net.direct();
        String address = "https://pinfold.deutsia.com/s/" + "A".repeat(22);
        // 1.2 seconds, four times one step.
        String body = "x".repeat(120_000);
        net.web.enqueue(new MockResponse().setResponseCode(201).throttleBody(10_000, 100, TimeUnit.MILLISECONDS));
        assertEquals(201, core.run("1", core.begin("1"), "share", address, body).status);
        assertEquals(body.length(), net.web.takeRequest().getBodySize());
        net.web.enqueue(new MockResponse().setBody(body).throttleBody(10_000, 100, TimeUnit.MILLISECONDS));
        assertEquals(body, core.request("2", "share", address).body);
        net.web.enqueue(new MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE));
        rejects("TIMEOUT", () -> core.request("3", "share", address));
        net.web.enqueue(new MockResponse().setBody("x".repeat(1000)).throttleBody(1, 100, TimeUnit.MILLISECONDS));
        rejects("TIMEOUT", () -> core.request("4", "share", address));
    }

    // Changing the setting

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
    public void switchingCancelsEverythingRunning() throws Exception {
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
        net.onion();
        assertEquals(epoch + 1, state().getInt("epoch"));
        assertEquals("CANCELLED", codeOf(search));
        assertEquals("CANCELLED", codeOf(picture));
        assertEquals("CANCELLED", codeOf(file));
        rejects("CANCELLED", () -> TestNet.readAll(film));
        // A player opened before cannot keep using it.
        int before = net.connections.size();
        rejects("CANCELLED", () -> player.newCall(new Request.Builder().url(TestNet.MP4).build()).execute());
        assertEquals(before, net.connections.size());
        assertFilesGone();
    }

    @Test
    public void aDownloadDoesNotGoOnAnotherWay() throws Exception {
        net.instance("https://instance.example");
        Router.Files files = net.core().files();
        net.web.enqueue(TestNet.picture());
        files.fetch(TestNet.JPG, 1 << 20).file.delete();
        net.direct();
        rejects("CANCELLED", () -> files.fetch(TestNet.JPG, 1 << 20));
        assertEquals(1, net.web.getRequestCount());
        net.web.enqueue(TestNet.picture());
        net.core().files().fetch(TestNet.JPG, 1 << 20).file.delete();
        net.core().block("damaged");
        rejects("BLOCKED", () -> files.fetch(TestNet.JPG, 1 << 20));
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
    public void testAsksTheGivenInstanceWithoutSwitching() throws Exception {
        net.direct();
        String before = net.core().stateJson();
        JSONObject onion = TestNet.config(TestNet.ONION);
        net.plain.enqueue(new MockResponse().setBody("<a class=\"img-result\"><img src=\"/i.pinimg.com/236x/a.jpg\">"));
        net.plain.enqueue(TestNet.picture());
        RouterCore.TestResult fine = net.core().test(onion, false);
        assertNull(fine.code);
        assertEquals("path", fine.images);
        assertEquals("/search.php?q=flowers", net.plain.takeRequest().getPath());
        assertEquals("/i.pinimg.com/236x/a.jpg", net.plain.takeRequest().getPath());
        // It lets everybody in, but gets nothing from Pinterest.
        for (int i = 0; i < 2; i++) net.plain.enqueue(new MockResponse().setBody("<div class=\"img-container\">"));
        assertEquals("BAD_CONTENT", net.core().test(onion, false).code);
        for (int i = 0; i < 2; i++) net.plain.takeRequest();
        // An instance with a page of its own.
        net.plain.enqueue(new MockResponse().setBody("<figure><img src=\"/image_proxy.php?url=https%3A%2F%2Fi.pinimg.com%2F474x%2Fa.jpg\" alt=\"\">"));
        net.plain.enqueue(TestNet.picture());
        RouterCore.TestResult other = net.core().test(onion, false);
        assertNull(other.code);
        assertEquals("query", other.images);
        net.plain.takeRequest();
        assertEquals("https://i.pinimg.com/474x/a.jpg", net.plain.takeRequest().getRequestUrl().queryParameter("url"));
        for (int i = 0; i < 2; i++) net.plain.enqueue(new MockResponse().setBody("<html>checking your browser<img src=\"/logo.png\"></html>"));
        assertEquals("BAD_CONTENT", net.core().test(onion, false).code);
        for (int i = 0; i < 2; i++) net.plain.enqueue(html(403));
        assertEquals("BAD_CONTENT", net.core().test(onion, false).code);
        assertEquals("INVALID_ROUTE", net.core().test(new JSONObject(), true).code);
        assertEquals("INVALID_ROUTE", net.core().test(TestNet.DIRECT, true).code);
        net.socks.close();
        assertEquals("ROUTE_DOWN", net.core().test(onion, false).code);
        assertEquals(before, net.core().stateJson());
        nothingOutsideSocks();
        assertEquals(0, net.web.getRequestCount());
    }

    private static MockResponse results(int count) {
        StringBuilder page = new StringBuilder("<div class=\"img-container\"><img src=\"/logo.png\">");
        for (int i = 0; i < count; i++) {
            page.append("<a class=\"img-result\"><img src=\"/image_proxy.php?w=1&amp;url=https%3A%2F%2Fi.pinimg.com%2F236x%2F").append(i).append(".jpg\"></a>");
        }
        return new MockResponse().setBody(page.toString());
    }

    private String testedOnion() {
        return net.core().test(TestNet.config(TestNet.ONION), false).code;
    }

    @Test
    public void testNeedsOneOfThreePictures() throws Exception {
        net.direct();
        net.plain.enqueue(results(9));
        net.plain.enqueue(html(502));
        net.plain.enqueue(html(200));
        net.plain.enqueue(TestNet.picture());
        assertNull(testedOnion());
        assertEquals("/search.php?q=flowers", net.plain.takeRequest().getPath());
        for (int i = 0; i < 3; i++) {
            assertEquals("https://i.pinimg.com/236x/" + i + ".jpg", net.plain.takeRequest().getRequestUrl().queryParameter("url"));
        }
        net.plain.enqueue(results(9));
        for (int i = 0; i < 3; i++) net.plain.enqueue(html(502));
        assertEquals("NO_PICTURES", testedOnion());
        assertEquals(8, net.plain.getRequestCount());
        // The only picture there is gets three tries as well.
        net.plain.enqueue(results(1));
        net.plain.enqueue(html(502));
        net.plain.enqueue(TestNet.picture());
        assertNull(testedOnion());
        nothingOutsideSocks();
        assertEquals(0, net.web.getRequestCount());
    }

    @Test
    public void testAsksAgainAfterAPassingErrorButNotAfterTooManyRequests() throws Exception {
        net.direct();
        net.plain.enqueue(html(502));
        net.plain.enqueue(results(1));
        net.plain.enqueue(TestNet.picture());
        assertNull(testedOnion());
        for (int i = 0; i < 2; i++) net.plain.enqueue(html(503));
        assertEquals("SERVER_ERROR", testedOnion());
        assertEquals(5, net.plain.getRequestCount());
        net.plain.enqueue(html(429));
        assertEquals("TOO_MANY", testedOnion());
        net.plain.enqueue(html(404));
        assertEquals("BAD_CONTENT", testedOnion());
        assertEquals(7, net.plain.getRequestCount());
        nothingOutsideSocks();
        assertEquals(0, net.web.getRequestCount());
    }

    @Test
    public void thePageHearsOnlyOfPicturesThatTheInstanceSent() throws Exception {
        AtomicInteger came = new AtomicInteger();
        RouterCore core = net.direct();
        core.onPicture(came::incrementAndGet);
        net.web.enqueue(TestNet.picture());
        TestNet.readAll(core.openImage(TestNet.JPG).body);
        assertEquals(0, came.get());
        net.onion();
        // Neither an error nor, further down, a copy on the phone is one.
        net.plain.enqueue(html(502));
        core.openImage("https://i.pinimg.com/736x/aa/bb/dd.jpg").close();
        assertEquals(0, came.get());
        net.plain.enqueue(TestNet.picture());
        TestNet.readAll(core.openImage("https://i.pinimg.com/736x/aa/bb/dd.jpg").body);
        assertEquals(1, came.get());
        TestNet.readAll(core.openImage("https://i.pinimg.com/736x/aa/bb/dd.jpg").body);
        assertEquals(1, came.get());
        // One that breaks off did not come.
        net.plain.enqueue(TestNet.picture().setSocketPolicy(SocketPolicy.DISCONNECT_DURING_RESPONSE_BODY));
        try {
            TestNet.readAll(core.openImage("https://i.pinimg.com/736x/aa/bb/ee.jpg").body);
        } catch (IOException e) {
            // As expected.
        }
        assertEquals(1, came.get());
        net.plain.enqueue(TestNet.picture());
        core.prefetch(List.of("https://i.pinimg.com/736x/aa/bb/ff.jpg")).run();
        assertEquals(2, came.get());
        // The check of another one says nothing about the one in use.
        net.plain.enqueue(results(1));
        net.plain.enqueue(TestNet.picture());
        assertNull(testedOnion());
        assertEquals(2, came.get());
    }

    @Test
    public void testNeverFollowsAPictureAwayFromTheInstance() throws Exception {
        net.direct();
        // A page that leads straight to Pinterest. The pictures are still asked for at the instance.
        net.plain.enqueue(new MockResponse().setBody("<a class=\"img-result\"><img src=\"https://i.pinimg.com/236x/a.jpg\"><img src=\"//evil.example/b.jpg\">"));
        for (int i = 0; i < 3; i++) net.plain.enqueue(new MockResponse().setResponseCode(302).setHeader("Location", "https://i.pinimg.com/236x/a.jpg"));
        assertEquals("NO_PICTURES", testedOnion());
        assertEquals(4, net.plain.getRequestCount());
        for (String target : net.socks.targets) assertEquals(TestNet.ONION.substring(7) + ":80", target);
        nothingOutsideSocks();
        assertEquals(0, net.web.getRequestCount());
    }

    @Test
    public void testDoesNotWaitThreeTimesForASilentInstance() throws Exception {
        net.env.timeoutMs = 400;
        net.direct();
        net.plain.enqueue(results(9));
        net.plain.enqueue(new MockResponse().setSocketPolicy(okhttp3.mockwebserver.SocketPolicy.NO_RESPONSE));
        assertEquals("NO_PICTURES", testedOnion());
        assertEquals(2, net.plain.getRequestCount());
    }

    @Test
    public void testThatIsStoppedAsksForNothingMore() throws Exception {
        RouterCore core = net.direct();
        net.plain.enqueue(results(9));
        net.plain.enqueue(new MockResponse().setSocketPolicy(okhttp3.mockwebserver.SocketPolicy.NO_RESPONSE));
        Flight flight = core.begin("check");
        Thread stop = new Thread(() -> {
            try {
                net.plain.takeRequest();
                net.plain.takeRequest();
            } catch (InterruptedException e) {
                return;
            }
            core.cancel("check");
        });
        stop.start();
        assertEquals("CANCELLED", core.test("check", flight, TestNet.config(TestNet.ONION), false).code);
        assertEquals(2, net.plain.getRequestCount());
    }

    @Test
    public void searchResultsTeachTheFormOfPictureAddresses() throws Exception {
        RouterCore core = net.onion();
        int epoch = state().getInt("epoch");
        net.plain.enqueue(new MockResponse().setBody("<img src=\"/logo.png\"><img alt='' src='/i.pinimg.com/236x/a.jpg'>"));
        search(core);
        net.plain.takeRequest();
        net.plain.enqueue(TestNet.picture());
        core.openImage(TestNet.JPG).close();
        assertEquals("/i.pinimg.com/736x/aa/bb/cc.jpg", net.plain.takeRequest().getPath());
        // Kept, and not mistaken for a new choice.
        assertEquals(epoch, state().getInt("epoch"));
        net.restart();
        assertEquals("path", state().getJSONObject("config").getString("images"));
        net.plain.enqueue(new MockResponse().setBody("<p>No pictures</p>"));
        search(net.core());
        assertEquals("path", state().getJSONObject("config").getString("images"));
        net.plain.enqueue(new MockResponse().setBody("<img src=\"/image_proxy.php?url=https://i.pinimg.com/236x/a.jpg\">"));
        search(net.core());
        assertEquals("query", state().getJSONObject("config").getString("images"));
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
        core.prefetch(Collections.singletonList(TestNet.JPG)).run();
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
    public void listenerHearsEveryChange() throws Exception {
        List<String> heard = new java.util.ArrayList<>();
        java.util.function.Consumer<String> first = heard::add;
        java.util.function.Consumer<String> second = heard::add;
        net.core().onChange(first);
        net.onion();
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
        core.prefetch(Collections.singletonList(TestNet.JPG)).run();
        core.clearCache();
        assertEquals(0, core.cacheBytes());
        assertEquals(0, files());
        core.setCache(0L, null);
        assertEquals(0, core.cacheMax());
        net.web.enqueue(TestNet.picture());
        core.prefetch(Collections.singletonList(TestNet.JPG)).run();
        assertEquals(0, files());
        core.setCache(50L << 20, null);
        net.web.enqueue(TestNet.picture());
        core.prefetch(Collections.singletonList(TestNet.JPG)).run();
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
