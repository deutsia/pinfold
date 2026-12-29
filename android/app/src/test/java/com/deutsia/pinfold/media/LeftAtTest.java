package com.deutsia.pinfold.media;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class LeftAtTest {
    @Test
    public void theSameVideoGoesOnOnceAndAnotherOneForgetsIt() {
        LeftAt.keep("a", 7_000);
        assertEquals(7_000, LeftAt.take("a", 0));
        assertEquals(0, LeftAt.take("a", 0));

        LeftAt.keep("a", 7_000);
        assertEquals(0, LeftAt.take("b", 0));
        assertEquals(0, LeftAt.take("a", 0));
        assertEquals(3_000, LeftAt.take("a", 3_000));
    }
}
