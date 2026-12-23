package com.deutsia.pinfold.media;

import static org.junit.Assert.assertEquals;

import com.deutsia.pinfold.R;
import com.deutsia.pinfold.net.RouteException;

import org.junit.Test;

import java.io.IOException;

public class FailureTextTest {
    private static final String TOR = "{\"config\":{\"mode\":\"tor\",\"port\":9050},\"blocked\":null}";

    private static Throwable wrapped(String code) {
        return new Exception("player", new IOException("source", new RouteException(code)));
    }

    @Test
    public void aSilentRouteIsNamed() {
        assertEquals(R.string.player_tor_down, FailureText.of(wrapped("ROUTE_DOWN"), TOR));
        assertEquals(R.string.player_proxy_down, FailureText.of(wrapped("ROUTE_DOWN"), "{\"config\":{\"type\":\"http\",\"mode\":\"proxy\"}}"));
        assertEquals(R.string.player_route_down, FailureText.of(wrapped("ROUTE_DOWN"), "{\"config\":{\"mode\":\"direct\"}}"));
    }

    @Test
    public void otherCauses() {
        assertEquals(R.string.player_offline, FailureText.of(wrapped("OFFLINE"), TOR));
        assertEquals(R.string.player_timeout, FailureText.of(wrapped("TIMEOUT"), TOR));
        assertEquals(R.string.player_failed, FailureText.of(wrapped("BAD_CONTENT"), TOR));
        assertEquals(R.string.player_failed, FailureText.of(new IOException("decoder"), TOR));
        assertEquals(R.string.player_failed, FailureText.of(null, TOR));
    }
}
