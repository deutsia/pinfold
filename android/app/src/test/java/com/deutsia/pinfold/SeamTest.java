package com.deutsia.pinfold;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertSame;

import com.deutsia.pinfold.net.Fetched;
import com.deutsia.pinfold.net.RouteException;

import org.json.JSONObject;
import org.junit.Test;

import java.io.File;
import java.io.IOException;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;

public class SeamTest {
    @Test
    public void routeExceptionCarriesItsCode() {
        IOException e = new RouteException("ROUTE_DOWN");
        assertEquals("ROUTE_DOWN", ((RouteException) e).code);
        assertEquals("ROUTE_DOWN", e.getMessage());
    }

    @Test
    public void fetchedKeepsWhatItIsGiven() {
        byte[] head = {1, 2};
        Fetched f = new Fetched(head, new File("a"), "image/jpeg", "jpg");
        assertSame(head, f.head);
        assertEquals("a image/jpeg jpg", f.file.getName() + " " + f.mime + " " + f.ext);
    }

    /** Plain JVM tests get the real org.json and a local web server, not Android's empty stubs. */
    @Test
    public void testLibrariesWork() throws Exception {
        assertEquals(3, new JSONObject("{\"a\":[1,2,3]}").getJSONArray("a").length());
        try (MockWebServer server = new MockWebServer()) {
            server.enqueue(new MockResponse().setBody("ok"));
            Request request = new Request.Builder().url(server.url("/x")).build();
            try (Response response = new OkHttpClient().newCall(request).execute()) {
                assertEquals("ok", response.body().string());
            }
        }
    }
}
