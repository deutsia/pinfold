package com.deutsia.pinfold.net;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Predicate;

import okhttp3.mockwebserver.Dispatcher;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.RecordedRequest;
import okhttp3.mockwebserver.SocketPolicy;
import okio.Buffer;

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
        String[] names = new File(net.dir, "files/saved").list();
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
}
