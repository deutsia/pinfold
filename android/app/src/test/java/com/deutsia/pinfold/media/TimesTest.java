package com.deutsia.pinfold.media;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

import java.util.Locale;

public class TimesTest {
    @Test
    public void clock() {
        assertEquals("0:00", Times.clock(-5, Locale.US));
        assertEquals("0:00", Times.clock(999, Locale.US));
        assertEquals("0:17", Times.clock(17_400, Locale.US));
        assertEquals("12:05", Times.clock(725_000, Locale.US));
        assertEquals("1:02:03", Times.clock(3_723_000, Locale.US));
    }
}
