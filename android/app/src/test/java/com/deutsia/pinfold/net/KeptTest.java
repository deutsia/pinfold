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
    private static final String INSTANCE = "https://instance.example";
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
    public void whatTheInstanceSaysIsGoneIsStillThereWhenSomebodyLooksWithoutIt() throws Exception {
        net.instance(INSTANCE);
        List<String> asked = answer(p -> true, new MockResponse().setResponseCode(404));
        net.core().keep(List.of(TestNet.JPG), true);
        net.core().keep(List.of(TestNet.JPG), true);
        assertEquals(1, asked.size());
        net.direct();
        asked = answer(p -> false, null);
        assertArrayEquals(jpeg(736), shown(TestNet.JPG));
        assertEquals(1, asked.size());
        assertEquals("shown", offline(TestNet.JPG));
        assertEquals(0, notes().length);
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
        net.core().setCache(0L, null);
        cutOff();
        assertArrayEquals(jpeg(474), shown(TestNet.JPG));
        answer(p -> false, null);
        assertArrayEquals(jpeg(736), shown(TestNet.JPG));
        cutOff();
        assertArrayEquals("it became the copy", jpeg(736), shown(TestNet.JPG));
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

    // An instance is turned on or off

    @Test
    public void afterASwitchOnlyWhatSomebodyLooksAtIsFetched() throws Exception {
        List<String> all = pictures(20);
        net.direct();
        cutOff();
        net.core().keep(all, true);
        assertEquals(0, copies());
        List<String> asked = answer(p -> false, null);
        net.instance(INSTANCE);
        net.core().keep(all, false);
        assertEquals("not all at once", List.of(), asked);
        assertArrayEquals(jpeg(736), shown(all.get(3)));
        assertEquals(1, asked.size());
        assertEquals(1, copies());
        assertEquals("shown", offline(all.get(3)));

        // What is saved afterwards gets its copy at once.
        net.core().keep(List.of(TestNet.JPG), false);
        assertEquals(2, copies());

        asked.clear();
        List<String> now = new ArrayList<>(all);
        now.add(TestNet.JPG);
        net.core().shutdown();
        net.restart();
        net.core().keep(now, true);
        assertEquals("nor at the next start", List.of(), asked);
        net.direct();
        net.core().keep(now, false);
        assertEquals("nor after it is off", List.of(), asked);
        assertArrayEquals(jpeg(736), shown(all.get(4)));
        assertEquals(List.of("/736x/p4/a.jpg"), asked);
        assertEquals(3, copies());
    }

    @Test
    public void whatWaitsAlsoWaitsInAnotherSize() throws Exception {
        List<String> sized = pictures(20);
        List<String> originals = new ArrayList<>();
        for (String url : sized) originals.add(url.replace("736x", "originals"));
        for (List<String> before : List.of(originals, sized)) {
            List<String> after = before == sized ? originals : sized;
            net.instance(INSTANCE);
            cutOff();
            net.core().keep(before, true);
            net.direct();
            List<String> asked = answer(p -> false, null);
            net.core().keep(after, false);
            net.core().shutdown();
            net.restart();
            net.core().keep(after, true);
            net.core().keep(before, true);
            assertEquals(List.of(), asked);
            assertEquals(0, copies());
        }
    }

    @Test
    public void aCopyStaysUntilThereIsOneInTheSizeThatIsWantedNow() throws Exception {
        String original = TestNet.JPG.replace("736x", "originals");
        net.direct();
        List<String> asked = answer(p -> false, null);
        net.core().keep(List.of(original), true);
        net.instance(INSTANCE);
        net.direct();
        asked.clear();
        net.core().keep(List.of(TestNet.JPG), true);
        assertEquals(List.of(), asked);
        assertEquals("shown", offline(original));
        shown(TestNet.JPG);
        net.core().keep(List.of(TestNet.JPG), true);
        assertEquals(1, copies());
        assertEquals("shown", offline(TestNet.JPG));
    }

    @Test
    public void theFirstChoiceOfPinterestIsNoSwitch() throws Exception {
        List<String> asked = answer(p -> false, null);
        net.core().keep(pictures(5), true);
        net.direct();
        net.core().keep(pictures(5), false);
        assertEquals(5, asked.size());
        // The same once more changes nothing.
        net.direct();
        net.core().keep(List.of(TestNet.JPG), false);
        assertEquals(6, asked.size());
    }

    @Test
    public void theFirstChoiceOfAnInstanceDoesNotSendItTheWholeLibrary() throws Exception {
        List<String> asked = answer(p -> false, null);
        net.core().keep(pictures(5), true);
        net.instance(INSTANCE);
        net.core().keep(pictures(5), false);
        assertEquals(List.of(), asked);
        net.instance("https://evil.example");
        net.core().keep(pictures(5), false);
        assertEquals("another instance", List.of(), asked);
    }

    @Test
    public void whatWaitsForItsTurnDoesNotGoTheOtherWay() throws Exception {
        List<String> asked = answer(p -> false, null);
        net.direct();
        Runnable waiting = net.core().keeping(pictures(5), true);
        net.instance(INSTANCE);
        waiting.run();
        net.core().keep(pictures(5), false);
        assertEquals(List.of(), asked);
        assertArrayEquals(jpeg(736), shown(pictures(1).get(0)));
        assertEquals(1, copies());
    }

    @Test
    public void aSwitchEndsWhatIsUnderWay() throws Exception {
        net.direct();
        List<String> asked = new CopyOnWriteArrayList<>();
        net.web.setDispatcher(new Dispatcher() {
            @Override
            public MockResponse dispatch(RecordedRequest r) {
                asked.add(r.getPath());
                if (asked.size() == 3) {
                    try {
                        net.instance(INSTANCE);
                    } catch (Exception e) {
                        throw new AssertionError(e);
                    }
                }
                return sized(736);
            }
        });
        net.core().keep(pictures(10), true);
        assertEquals(3, asked.size());
        assertTrue("an instance has other paths: " + asked, asked.stream().allMatch(p -> p.startsWith("/736x/")));
        net.core().keep(pictures(10), false);
        assertEquals(3, asked.size());
    }

    @Test
    public void onlySavedPicturesAreCopiedAndOnlyWhole() throws Exception {
        net.direct();
        answer(p -> false, null);
        shown(TestNet.JPG);
        assertEquals("not saved", 0, copies());
        cutOff();
        net.core().keep(List.of(OTHER), true);
        answer(p -> false, null);
        try (ImageReply r = net.core().openImage(OTHER)) {
            assertEquals(100, r.body.readNBytes(100).length);
        }
        assertEquals("scrolled away", 0, new File(net.dir, "files/saved").list().length);
        net.core().setCache(0L, null);
        answer(p -> true, sized(736).setSocketPolicy(SocketPolicy.DISCONNECT_DURING_RESPONSE_BODY));
        assertThrows(java.io.IOException.class, () -> shown(OTHER));
        assertEquals("broken off", 0, new File(net.dir, "files/saved").list().length);
        net.env.free = folder -> RouterCore.KEEP_FREE - 1;
        answer(p -> false, null);
        assertArrayEquals(jpeg(736), shown(OTHER));
        assertEquals("no room", 0, copies());
        net.env.free = folder -> Long.MAX_VALUE;
        assertArrayEquals(jpeg(736), shown(OTHER));
        assertEquals(1, copies());
    }

    @Test
    public void aTileIsCopiedSmallAndBecomesLargeWhenThePictureIsOpened() throws Exception {
        String tile = TestNet.JPG.replace("736x", "474x");
        net.instance(INSTANCE);
        cutOff();
        net.core().keep(List.of(TestNet.JPG), true);
        List<String> asked = answer(p -> false, null);
        net.direct();
        assertArrayEquals(jpeg(474), shown(tile));
        assertEquals(1, copies());
        // Pinterest heard of it a moment ago, so it may be asked for the larger one.
        assertArrayEquals(jpeg(736), shown(TestNet.JPG));
        assertEquals(1, copies());
        assertEquals("shown", offline(TestNet.JPG));
        assertArrayEquals(jpeg(736), shown(tile));
        assertEquals(2, asked.size());
        // At the next start none of these are made larger all at once.
        net.core().keep(List.of(TestNet.JPG.replace("736x", "1200x")), true);
        assertEquals(2, asked.size());
    }

    // An instance has sent a wrong picture

    private static final byte[] WRONG = TestNet.image(0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n');

    private void wrongCopy(String url) throws Exception {
        net.instance(INSTANCE);
        answer(p -> true, TestNet.picture().setHeader("Content-Type", "image/png").setBody(new Buffer().write(WRONG)));
        net.core().keep(List.of(url), true);
        assertArrayEquals(WRONG, shown(url));
    }

    @Test
    public void aWrongPictureFromAnInstanceIsReplacedWhenItIsOpenedWithoutIt() throws Exception {
        wrongCopy(TestNet.JPG);
        List<String> asked = answer(p -> false, null);
        assertEquals("never with an instance on", false, net.core().renew(TestNet.JPG));
        net.direct();
        assertArrayEquals("seeing it in a list asks nobody", WRONG, shown(SMALL));
        assertEquals(List.of(), asked);
        // Not smaller than it was.
        assertEquals(true, net.core().renew(SMALL));
        assertEquals(List.of("/736x/aa/bb/cc.jpg"), asked);
        net.core().block("damaged");
        assertArrayEquals(jpeg(736), shown(TestNet.JPG));
        net.direct();
        assertEquals("once is enough", false, net.core().renew(TestNet.JPG));
        assertEquals(1, asked.size());
        assertEquals(1, copies());
    }

    @Test
    public void theOldCopyStaysUntilTheNewOneIsWhole() throws Exception {
        wrongCopy(TestNet.JPG);
        net.direct();
        for (MockResponse bad : List.of(new MockResponse().setResponseCode(404), new MockResponse().setResponseCode(503),
            new MockResponse().setHeader("Content-Type", "image/jpeg").setBody("<html>"),
            sized(736).setSocketPolicy(SocketPolicy.DISCONNECT_DURING_RESPONSE_BODY))) {
            answer(p -> true, bad);
            assertEquals(false, net.core().renew(TestNet.JPG));
            assertArrayEquals(WRONG, shown(TestNet.JPG));
            assertEquals("nothing is left over", 1, new File(net.dir, "files/saved").list().length);
        }
        net.online = false;
        assertEquals(false, net.core().renew(TestNet.JPG));
        net.online = true;
        assertArrayEquals(WRONG, shown(TestNet.JPG));
        answer(p -> false, null);
        assertEquals(true, net.core().renew(TestNet.JPG));
    }

    @Test
    public void whatCameFromPinterestIsNotAskedForAgainNorReplacedByAnInstance() throws Exception {
        net.direct();
        List<String> asked = answer(p -> false, null);
        String less = TestNet.JPG.replace("736x", "474x");
        net.core().keep(List.of(less), true);
        assertEquals(false, net.core().renew(less));
        assertEquals("one that is not saved", false, net.core().renew(OTHER));
        assertEquals(1, asked.size());
        net.instance(INSTANCE);
        answer(p -> true, TestNet.picture().setHeader("Content-Type", "image/png").setBody(new Buffer().write(WRONG)));
        assertArrayEquals("larger on the screen", WRONG, shown(TestNet.JPG));
        net.core().keep(List.of(TestNet.JPG), true);
        assertArrayEquals("the copy is still the good one", jpeg(474), shown(less));
    }

    @Test
    public void nobodyKnowsWhereCopiesOfOlderVersionsCameFrom() throws Exception {
        net.direct();
        File file = new File(net.dir, "files/saved/" + ByteString.encodeUtf8("aa/bb/cc").sha256().hex());
        file.getParentFile().mkdirs();
        List<String> asked = answer(p -> false, null);
        Files.write(file.toPath(), jpeg(736));
        assertEquals("the same picture", false, net.core().renew(TestNet.JPG));
        assertEquals(1, asked.size());
        assertEquals("known from now on", false, net.core().renew(TestNet.JPG));
        assertEquals(1, asked.size());
        Files.write(file.toPath(), WRONG);
        net.core().setCache(0L, null);
        assertEquals(true, net.core().renew(SMALL));
        assertArrayEquals(jpeg(736), shown(TestNet.JPG));
    }

    @Test
    public void aLargeCopyOfAnOlderVersionIsNotReplacedByASmallerOne() throws Exception {
        net.direct();
        File file = new File(net.dir, "files/saved/" + ByteString.encodeUtf8("aa/bb/cc").sha256().hex());
        file.getParentFile().mkdirs();
        // 900 is the whole width of that picture. It can only have come from the address for 1200.
        for (int width : new int[] {1200, 900}) {
            Files.write(file.toPath(), jpeg(width));
            net.core().setCache(0L, null);
            answer(p -> p.startsWith("/1200x/"), new MockResponse().setResponseCode(404));
            assertEquals(false, net.core().renew(SMALL));
            assertArrayEquals(jpeg(width), shown(TestNet.JPG));
            List<String> asked = answer(p -> p.startsWith("/1200x/"), sized(width));
            assertEquals("the same picture", false, net.core().renew(SMALL));
            assertEquals(List.of("/1200x/aa/bb/cc.jpg"), asked);
            assertEquals("known from now on", false, net.core().renew(SMALL));
            assertEquals(1, asked.size());
            assertArrayEquals(jpeg(width), shown(TestNet.JPG));
        }
    }

    @Test
    public void aSmallCopyFromBeforeAnInstanceWasOnBecomesLargeWhenThePictureIsOpened() throws Exception {
        String tile = TestNet.JPG.replace("736x", "474x");
        net.instance(INSTANCE);
        cutOff();
        net.core().keep(List.of(TestNet.JPG), true);
        List<String> asked = answer(p -> false, null);
        net.direct();
        shown(tile);
        net.core().shutdown();
        net.restart();
        net.core().keep(List.of(TestNet.JPG), true);
        net.instance(INSTANCE);
        net.direct();
        net.core().setCache(0L, null);
        asked.clear();
        assertArrayEquals("in a list nobody is asked", jpeg(474), shown(TestNet.JPG));
        assertEquals(List.of(), asked);
        assertEquals(true, net.core().renew(TestNet.JPG));
        assertArrayEquals(jpeg(736), shown(TestNet.JPG));
        assertEquals("once is enough", false, net.core().renew(TestNet.JPG));
        assertEquals(List.of("/736x/aa/bb/cc.jpg"), asked);
        assertEquals("shown", offline(TestNet.JPG));
    }

    private String copyOnly(String url) throws Exception {
        try (ImageReply r = net.core().openCopy(url)) {
            return r.status == 200 ? "shown" : "" + r.status;
        }
    }

    @Test
    public void whereNobodyMayBeAskedOnlyCopiesAreShown() throws Exception {
        String original = TestNet.JPG.replace("736x", "originals");
        net.direct();
        List<String> asked = answer(p -> false, null);
        for (String kept : List.of(TestNet.JPG, original)) {
            net.core().keep(List.of(), true);
            for (String url : List.of(TestNet.JPG, SMALL, original, "https://i.pinimg.com/75x75_RS/a.jpg", "https://evil.example/a.jpg"))
                assertEquals("404", copyOnly(url));
            net.core().keep(List.of(kept), true);
            asked.clear();
            for (String url : List.of(TestNet.JPG, SMALL, original)) assertEquals("shown", copyOnly(url));
            assertEquals("404", copyOnly(OTHER));
            assertEquals(List.of(), asked);
        }
    }
}
