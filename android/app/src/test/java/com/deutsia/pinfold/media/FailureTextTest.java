package com.deutsia.pinfold.media;

import static org.junit.Assert.assertEquals;

import com.deutsia.pinfold.R;
import com.deutsia.pinfold.net.RouteException;

import org.junit.Test;

import java.io.IOException;

public class FailureTextTest {
    private static Throwable wrapped(String code) {
        return new Exception("player", new IOException("source", new RouteException(code)));
    }

    @Test
    public void everyCauseHasItsText() {
        assertEquals(R.string.player_offline, FailureText.of(wrapped("OFFLINE")));
        assertEquals(R.string.player_timeout, FailureText.of(wrapped("TIMEOUT")));
        assertEquals(R.string.player_failed, FailureText.of(wrapped("BAD_CONTENT")));
        assertEquals(R.string.player_failed, FailureText.of(new IOException("decoder")));
        assertEquals(R.string.player_failed, FailureText.of(null));
    }
}
