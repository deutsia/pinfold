package com.deutsia.pinfold.media;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import androidx.media3.datasource.HttpDataSource;

import com.deutsia.pinfold.net.RouteException;

import org.junit.Test;

import java.io.IOException;
import java.net.SocketTimeoutException;
import java.util.Collections;

public class RetryPolicyTest {
    @Test
    public void aRefusalByTheRouterIsFinal() {
        for (String code : new String[] {"BLOCKED", "NOT_ALLOWED", "NOT_ON_ROUTE", "CANCELLED", "TLS"}) {
            assertTrue(code, RetryPolicy.isFinal(new IOException("wrapped by Media3", new RouteException(code))));
        }
    }

    @Test
    public void aPassingFaultIsTriedAgain() {
        for (String code : new String[] {"TIMEOUT", "IO", "OFFLINE", "ROUTE_DOWN"}) {
            assertFalse(code, RetryPolicy.isFinal(new RouteException(code)));
        }
        assertFalse(RetryPolicy.isFinal(new SocketTimeoutException()));
    }

    private static IOException status(int code) {
        return new HttpDataSource.InvalidResponseCodeException(code, "", null, Collections.emptyMap(), null, new byte[0]);
    }

    @Test
    public void aRefusalByTheServerIsFinalButAServerFaultIsNot() {
        for (int code : new int[] {403, 404, 410, 429}) assertTrue(RetryPolicy.isFinal(status(code)));
        for (int code : new int[] {500, 503}) assertFalse(RetryPolicy.isFinal(status(code)));
    }
}
