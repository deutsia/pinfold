package com.deutsia.pinfold.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertThrows;

import com.deutsia.pinfold.net.RouteException;

import org.junit.Test;

import okhttp3.Call;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;

public class MediaCallsTest {
    @Test
    public void onlyTheTwoNeededHeadersReachTheServer() throws Exception {
        try (MockWebServer server = new MockWebServer()) {
            server.enqueue(new MockResponse().setBody("ok"));
            OkHttpClient router = new OkHttpClient.Builder()
                .addInterceptor(c -> c.proceed(c.request().newBuilder().header("User-Agent", "router").build())).build();
            Request asked = new Request.Builder().url(server.url("/v.mp4"))
                .header("Range", "bytes=10-20").header("Accept-Encoding", "identity")
                .header("Icy-MetaData", "1").header("User-Agent", "Media3").header("Referer", "x").header("CMCD-Request", "bl=1").build();
            try (Response response = new MediaCalls(router).newCall(asked).execute()) {
                assertEquals("ok", response.body().string());
            }
            RecordedRequest seen = server.takeRequest();
            assertEquals("/v.mp4", seen.getPath());
            assertEquals("bytes=10-20", seen.getHeader("Range"));
            assertEquals("identity", seen.getHeader("Accept-Encoding"));
            assertEquals("router", seen.getHeader("User-Agent"));
            for (String name : new String[] {"Icy-MetaData", "Referer", "CMCD-Request"}) assertNull(name, seen.getHeader(name));
        }
    }

    @Test
    public void theRoutersRefusalComesThroughUnchanged() {
        RouteException refusal = new RouteException("NOT_ALLOWED");
        OkHttpClient router = new OkHttpClient.Builder().addInterceptor(c -> { throw refusal; }).build();
        Call call = new MediaCalls(router).newCall(new Request.Builder().url("https://evil.example/a.ts").build());
        assertSame(refusal, assertThrows(RouteException.class, call::execute));
    }
}
