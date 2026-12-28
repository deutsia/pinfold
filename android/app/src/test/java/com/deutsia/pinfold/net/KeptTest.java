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

import okhttp3.mockwebserver.MockResponse;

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
}
