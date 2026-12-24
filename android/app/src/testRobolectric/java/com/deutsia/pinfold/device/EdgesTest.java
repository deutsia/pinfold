package com.deutsia.pinfold.device;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import androidx.core.graphics.Insets;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;

@RunWith(RobolectricTestRunner.class)
public class EdgesTest {
    @Test
    public void thePageLearnsHowLargeTheBarsAre() {
        String s = Edges.script(Insets.of(0, 97, 0, 63), false, 2.8125f);
        assertTrue(s, s.contains("'--safe-area-inset-top','35px'") && s.contains("'--safe-area-inset-bottom','23px'"));
        assertTrue("there may be no page yet", s.startsWith("if(document.documentElement){") && s.endsWith("}"));
        String typing = Edges.script(Insets.of(0, 97, 0, 63), true, 2.8125f);
        assertTrue(typing, typing.contains("'--safe-area-inset-bottom','0px'"));
    }

    @Test
    public void readsTheVersion() {
        assertEquals(113, Edges.major("113.0.5672.136"));
        assertEquals(0, Edges.major(null));
        assertEquals(0, Edges.major("x"));
    }
}
