package com.deutsia.pinfold.net;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;

import java.io.File;
import java.net.UnknownHostException;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.function.Predicate;

import okhttp3.Dns;
import okhttp3.mockwebserver.Dispatcher;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.RecordedRequest;
import okhttp3.mockwebserver.SocketPolicy;
import okio.Buffer;
import okio.ByteString;

/** Saved pictures can be seen without a connection. */
public class KeptTest {
    private static final String SMALL = TestNet.JPG.replace("736x", "236x");
    private static final String OTHER = "https://i.pinimg.com/736x/dd/ee/ff.jpg";
    private TestNet net;

    @Before
    public void open() throws Exception {
        net = new TestNet();
    }

    @After
    public void close() throws Exception {
        net.close();
    }

    private String offline(String url) {
        net.online = false;
        try {
            return new String(TestNet.readAll(net.core().openImage(url).body)).isEmpty() ? "empty" : "shown";
        } catch (Exception e) {
            return e instanceof RouteException ? ((RouteException) e).code : e.toString();
        } finally {
            net.online = true;
        }
    }

    private int copies() {
        String[] names = new File(net.dir, "files/saved").list((dir, name) -> !name.endsWith(".gone"));
        return names == null ? 0 : names.length;
    }

    @Test
    public void aSavedPictureIsThereInEverySizeAlsoAfterARestart() throws Exception {
        net.direct();
        net.web.enqueue(TestNet.picture());
        net.core().keep(List.of(TestNet.JPG), true);
        net.core().shutdown();
        net.restart();
        assertArrayEquals(TestNet.JPEG, TestNet.readAll(net.core().openImage(SMALL).body));
        net.core().block("damaged");
        assertEquals("shown", offline(TestNet.JPG));
        assertEquals("nothing was asked for twice", 1, net.web.getRequestCount());
        assertEquals("the original is something else", "BLOCKED",
            assertThrows(RouteException.class, () -> net.core().openImage(TestNet.JPG.replace("736x", "originals"))).code);
    }

    @Test
    public void whatIsNoLongerSavedGoes() throws Exception {
        net.direct();
        net.web.enqueue(TestNet.picture());
        net.web.enqueue(TestNet.picture());
        net.core().keep(List.of(TestNet.JPG, OTHER), true);
        net.core().keep(List.of(SMALL), false);
        assertEquals(2, copies());
        net.core().keep(List.of(SMALL), true);
        assertEquals(1, copies());
        assertEquals("shown", offline(TestNet.JPG));
        assertEquals("one size is enough", 2, net.web.getRequestCount());
    }

    @Test
    public void aBrokenOneIsSkippedAndNoneIsKeptByHalves() throws Exception {
        net.direct();
        net.web.enqueue(new MockResponse().setResponseCode(404));
        net.web.enqueue(new MockResponse().setHeader("Content-Type", "image/jpeg").setBody("<html>"));
        net.web.enqueue(TestNet.picture());
        net.core().keep(List.of("https://i.pinimg.com/736x/a.jpg", "https://i.pinimg.com/736x/b.jpg", TestNet.JPG), true);
        assertEquals(1, copies());
    }

    @Test
    public void withoutAWayOutNothingIsTried() throws Exception {
        net.core().keep(List.of(TestNet.JPG), true);
        assertEquals(0, net.connections.size());
        net.direct();
        net.addresses.put("i.pinimg.com", "");
        net.online = false;
        net.core().keep(List.of(TestNet.JPG, OTHER), true);
        assertEquals("gave up after the first", 1, net.lookups.size());
    }

    @Test
    public void onAMeteredConnectionOnlyAFewAreFetched() throws Exception {
        net.direct();
        net.env.metered = () -> true;
        List<String> many = new ArrayList<>();
        for (int i = 0; i < RouterCore.KEEP_METERED + 5; i++) {
            many.add("https://i.pinimg.com/736x/" + i + ".jpg");
            net.web.enqueue(TestNet.picture());
        }
        // A board that is being saved comes in parts. All of them share the limit.
        net.core().keep(many.subList(0, 100), true);
        net.core().keep(many.subList(100, many.size()), false);
        assertEquals(RouterCore.KEEP_METERED, copies());
        net.core().keep(many, true);
        assertEquals(RouterCore.KEEP_METERED, copies());
        net.env.metered = () -> false;
        net.core().keep(many, true);
        assertEquals(many.size(), copies());
    }

    /** `broken` tells which addresses fail. The result is what was asked for. */
    private List<String> answer(Predicate<String> broken, MockResponse failure) {
        List<String> asked = new CopyOnWriteArrayList<>();
        net.web.setDispatcher(new Dispatcher() {
            @Override
            public MockResponse dispatch(RecordedRequest r) {
                asked.add(r.getPath());
                return broken.test(r.getPath()) ? failure.clone() : sized(r.getPath().contains("474x") ? 474 : 736);
            }
        });
        return asked;
    }

    private void cutOff() {
        answer(p -> true, new MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AFTER_REQUEST));
    }

    /** A JPEG whose header tells this width. */
    private static byte[] jpeg(int width) {
        return TestNet.image(0xFF, 0xD8, 0xFF, 0xE0, 0, 4, 1, 1, 0xFF, 0xC2, 0, 11, 8, 0, 100, width >> 8, width & 0xFF);
    }

    private static MockResponse sized(int width) {
        return TestNet.picture().setBody(new Buffer().write(jpeg(width)));
    }

    private static List<String> pictures(int count) {
        List<String> all = new ArrayList<>();
        for (int i = 0; i < count; i++) all.add("https://i.pinimg.com/736x/p" + i + "/a.jpg");
        return all;
    }

    private byte[] shown(String url) throws Exception {
        return TestNet.readAll(net.core().openImage(url).body);
    }

    @Test
    public void copiesLeaveRoomOnThePhone() throws Exception {
        net.direct();
        List<String> asked = answer(p -> false, null);
        List<Integer> left = new ArrayList<>(List.of(1, 1, 1));
        net.env.free = folder -> left.isEmpty() ? RouterCore.KEEP_FREE - 1 : RouterCore.KEEP_FREE + left.remove(0);
        net.core().keep(pictures(10), true);
        assertEquals(3, asked.size());
        assertEquals("those that are there stay", 3, copies());
        net.core().keep(pictures(10), true);
        assertEquals(3, asked.size());
        assertEquals(3, copies());
        net.env.free = folder -> Long.MAX_VALUE;
        net.core().keep(pictures(10), true);
        assertEquals(10, copies());
    }

    @Test
    public void failuresHereAndThereDoNotEndIt() throws Exception {
        net.direct();
        answer(p -> p.matches(".*p\\d*0/.*"), new MockResponse().setHeader("Content-Type", "image/jpeg").setBody("<Error>"));
        net.core().keep(pictures(100), true);
        assertEquals(90, copies());
    }

    @Test
    public void picturesThatAlwaysFailDoNotHoldUpTheOlderOnes() throws Exception {
        net.direct();
        List<String> asked = answer(p -> p.matches(".*/p[0-4]/.*"), new MockResponse().setResponseCode(500));
        net.core().keep(pictures(200), true);
        assertEquals(195, copies());
        assertEquals("the newest come first", "/736x/p0/a.jpg", asked.get(0));
    }

    private File[] notes() {
        return new File(net.dir, "files/saved").listFiles((dir, name) -> name.endsWith(".gone"));
    }

    private void weeksLater() {
        for (File note : notes()) note.setLastModified(System.currentTimeMillis() - 30L * 24 * 60 * 60 * 1000);
    }

    @Test
    public void picturesThatAreGoneAreRarelyAskedForAgain() throws Exception {
        net.direct();
        for (int status : new int[] {403, 404, 410}) {
            List<String> asked = answer(p -> p.contains("/p0/"), new MockResponse().setResponseCode(status));
            net.core().keep(pictures(2), true);
            net.core().keep(pictures(2), false);
            assertEquals(1, asked.stream().filter(p -> p.contains("/p0/")).count());
            weeksLater();
        }
        List<String> asked = answer(p -> false, null);
        net.core().keep(pictures(2), true);
        assertEquals("it is back", 1, asked.size());
        assertEquals(2, copies());
        assertEquals(0, notes().length);

        answer(p -> true, new MockResponse().setResponseCode(404));
        net.core().keep(List.of(OTHER), false);
        assertEquals(1, notes().length);
        net.core().keep(pictures(2), true);
        assertEquals("no longer saved", 0, notes().length);
    }

    @Test
    public void whatOneSaysIsGoneIsStillAskedForElsewhere() throws Exception {
        net.instance("https://instance.example");
        List<String> asked = answer(p -> true, new MockResponse().setResponseCode(404));
        net.core().keep(List.of(TestNet.JPG), true);
        net.core().keep(List.of(TestNet.JPG), true);
        assertEquals(1, asked.size());
        net.direct();
        net.core().keep(List.of(TestNet.JPG), true);
        assertEquals(2, asked.size());
        net.instance("https://instance.example");
        net.core().keep(List.of(TestNet.JPG), true);
        assertEquals(3, asked.size());
    }

    @Test
    public void picturesThatAreGoneDoNotUseUpWhatAMeteredConnectionMayFetch() throws Exception {
        net.direct();
        net.env.metered = () -> true;
        List<String> asked = answer(p -> !p.matches(".*/p\\d*7/.*"), new MockResponse().setResponseCode(404));
        net.core().keep(pictures(400), true);
        assertEquals(40, copies());
        assertEquals(400, asked.size());
        List<String> more = new ArrayList<>();
        for (int i = 0; i < 400; i++) more.add("https://i.pinimg.com/736x/q" + i + "/a.jpg");
        net.core().keep(more, false);
        assertEquals("it ends", RouterCore.KEEP_METERED_ASKED, asked.size());
    }

    @Test
    public void aServerInTroubleIsLeftAlone() throws Exception {
        net.direct();
        List<String> asked = answer(p -> true, new MockResponse().setResponseCode(503));
        net.core().keep(pictures(50), true);
        assertEquals(5, asked.size());
        asked = answer(p -> true, new MockResponse().setResponseCode(429));
        net.core().keep(pictures(50), true);
        assertEquals(1, asked.size());
    }

    @Test
    public void aSmallCopyIsOnlyUsedWhereNothingLargerComes() throws Exception {
        String less = TestNet.JPG.replace("736x", "474x");
        net.direct();
        List<String> asked = answer(p -> false, null);
        net.core().keep(List.of(less), true);
        assertArrayEquals(jpeg(474), shown(SMALL));
        assertEquals(1, asked.size());
        assertArrayEquals(jpeg(736), shown(TestNet.JPG));
        net.core().setCache(0L, null);
        cutOff();
        assertArrayEquals("without a connection", jpeg(474), shown(TestNet.JPG));
        answer(p -> true, new MockResponse().setResponseCode(404));
        assertArrayEquals("gone from Pinterest", jpeg(474), shown(TestNet.JPG));
        net.core().keep(List.of(TestNet.JPG), true);
        assertArrayEquals("not lost when the larger one failed", jpeg(474), shown(TestNet.JPG));

        asked = answer(p -> false, null);
        net.env.metered = () -> true;
        net.core().keep(List.of(TestNet.JPG), true);
        assertEquals(0, asked.size());
        net.env.metered = () -> false;
        weeksLater();
        net.core().keep(List.of(TestNet.JPG), true);
        net.core().keep(List.of(TestNet.JPG), true);
        assertEquals("fetched again once", 1, asked.size());
        assertEquals(1, copies());
        net.core().block("damaged");
        assertArrayEquals(jpeg(736), shown(TestNet.JPG));
    }

    @Test
    public void anOriginalIsThereAfterARestart() throws Exception {
        String original = TestNet.JPG.replace("736x", "originals");
        net.direct();
        net.web.enqueue(TestNet.picture());
        net.core().keep(List.of(original), true);
        net.core().shutdown();
        net.restart();
        net.core().block("damaged");
        assertArrayEquals(TestNet.JPEG, shown(original));
        // Versions up to 0.2.15 wrote nothing in front of it.
        Files.write(new File(net.dir, "files/saved").listFiles()[0].toPath(), jpeg(1200));
        assertArrayEquals(jpeg(1200), shown(original));
        assertEquals(1, net.web.getRequestCount());
    }

    @Test
    public void aSmallCopyDoesNotWaitLongForALargerOne() throws Exception {
        net.direct();
        answer(p -> false, null);
        net.core().keep(List.of(TestNet.JPG.replace("736x", "474x")), true);
        net.core().setCache(0L, null);
        for (SocketPolicy silent : List.of(SocketPolicy.NO_RESPONSE, SocketPolicy.STALL_SOCKET_AT_START)) {
            answer(p -> true, new MockResponse().setSocketPolicy(silent));
            long start = System.nanoTime();
            assertArrayEquals(jpeg(474), shown(TestNet.JPG));
            assertTrue((System.nanoTime() - start) / 1_000_000 < 3 * RouterCore.LARGER_MS);
        }
        // An address that is not found cannot be cancelled.
        Dns found = net.env.dns;
        CountDownLatch over = new CountDownLatch(1);
        net.restart();
        net.env.dns = host -> {
            try {
                over.await(10, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                throw new UnknownHostException(host);
            }
            return found.lookup(host);
        };
        List<String> asked = answer(p -> false, null);
        long start = System.nanoTime();
        assertArrayEquals(jpeg(474), shown(TestNet.JPG));
        assertTrue((System.nanoTime() - start) / 1_000_000 < 3 * RouterCore.LARGER_MS);
        over.countDown();
        Thread.sleep(300);
        assertEquals("given up", List.of(), asked);
        assertArrayEquals("the next one comes", jpeg(736), shown(TestNet.JPG));
    }

    @Test
    public void onlySomeAreFetchedAgainAtEachStart() throws Exception {
        net.direct();
        List<String> all = pictures(RouterCore.KEEP_LARGER + 5);
        List<String> less = new ArrayList<>();
        for (String url : all) less.add(url.replace("736x", "474x"));
        List<String> asked = answer(p -> false, null);
        net.core().keep(less, true);
        asked.clear();
        net.core().keep(all, true);
        assertEquals(RouterCore.KEEP_LARGER, asked.size());
        net.core().keep(all, true);
        net.core().keep(all, true);
        assertEquals(all.size(), asked.size());
        assertEquals(all.size(), copies());
    }

    @Test
    public void aCopyFromAnOlderVersionTellsItsSizeItself() throws Exception {
        net.direct();
        File file = new File(net.dir, "files/saved/" + ByteString.encodeUtf8("aa/bb/cc").sha256().hex());
        List<String> asked = answer(p -> false, null);
        // Pinterest does not enlarge: 600 is all there is of a picture that is no wider.
        for (byte[] old : List.of(jpeg(736), jpeg(600), TestNet.JPEG, TestNet.image(0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'))) {
            file.getParentFile().mkdirs();
            Files.write(file.toPath(), old);
            net.core().keep(List.of(TestNet.JPG), true);
            assertArrayEquals(old, shown(TestNet.JPG));
            assertEquals(0, asked.size());
        }
        Files.write(file.toPath(), jpeg(474));
        assertArrayEquals(jpeg(736), shown(TestNet.JPG));
        net.core().setCache(0L, null);
        cutOff();
        assertArrayEquals(jpeg(474), shown(TestNet.JPG));
    }

    @Test
    public void afterAnInstanceWasTurnedOffPinterestIsNotAskedForLargerOnes() throws Exception {
        net.instance("https://instance.example");
        List<String> asked = answer(p -> false, null);
        // The instance has them under its own addresses.
        net.core().keep(List.of(TestNet.JPG.replace("736x", "474x")), true);
        assertEquals(1, copies());
        asked.clear();
        net.direct();
        shown(TestNet.JPG);
        net.core().keep(List.of(TestNet.JPG), true);
        assertEquals(List.of(), asked);
        net.core().shutdown();
        net.restart();
        shown(TestNet.JPG);
        assertEquals("a new start is a new visit", 1, asked.size());
    }
}
