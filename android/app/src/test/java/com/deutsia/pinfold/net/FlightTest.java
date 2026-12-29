package com.deutsia.pinfold.net;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertSame;

import org.junit.Test;

import java.io.IOException;

public class FlightTest {
    @Test
    public void aFailureWithoutACodeOfItsOwnKeepsItsCause() {
        IOException full = new IOException("write failed: ENOSPC (No space left on device)");
        RouteException e = new Flight().explain(full, false, true);
        assertEquals("IO", e.code);
        assertSame(full, e.getCause());
    }
}
