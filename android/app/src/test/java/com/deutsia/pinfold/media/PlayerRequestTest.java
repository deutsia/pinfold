package com.deutsia.pinfold.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.content.pm.ActivityInfo;

import org.junit.Test;

public class PlayerRequestTest {
    private static final String URL = "https://v1.pinimg.com/videos/a.mp4";

    private static PlayerRequest request(boolean loop) {
        return PlayerRequest.of(URL, "mp4", " Vase ", 720, 1280, loop, false);
    }

    @Test
    public void keepsWhatThePageAsked() {
        PlayerRequest r = PlayerRequest.of(URL, "hls", " Vase ", 720, 1280, true, true);
        assertEquals(URL, r.url);
        assertEquals("Vase", r.title);
        assertTrue(r.hls && r.loop && r.muted);
        assertEquals(720, r.width);
        assertEquals(1280, r.height);
    }

    @Test
    public void refusesOtherSchemesAndTypes() {
        for (String url : new String[] {null, "", "http://v1.pinimg.com/a.mp4", "file:///data/a.mp4", "content://a/b", "data:video/mp4;base64,AA", "//v1.pinimg.com/a.mp4"}) {
            assertNull(url, PlayerRequest.of(url, "mp4", "", 1, 1, false, false));
        }
        assertNull(PlayerRequest.of(URL, null, "", 1, 1, false, false));
        assertNull(PlayerRequest.of(URL, "dash", "", 1, 1, false, false));
    }

    @Test
    public void aMissingTitleOrSizeIsNotAnError() {
        PlayerRequest r = PlayerRequest.of(URL, "mp4", null, 720, 0, false, false);
        assertEquals("", r.title);
        assertEquals(0, r.width);
        assertEquals(0, r.height);
    }

    @Test
    public void loopsOnlyUnderThirtySeconds() {
        assertTrue(request(true).loops(1));
        assertTrue(request(true).loops(29_999));
        assertFalse(request(true).loops(30_000));
        assertFalse(request(false).loops(5_000));
        // ExoPlayer's "unknown" is a large negative number.
        assertFalse(request(true).loops(Long.MIN_VALUE + 1));
        assertFalse(request(true).loops(0));
    }

    @Test
    public void screenFollowsTheShape() {
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE, PlayerRequest.orientation(1280, 720));
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT, PlayerRequest.orientation(720, 1280));
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED, PlayerRequest.orientation(500, 500));
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED, PlayerRequest.orientation(0, 0));
    }
}
