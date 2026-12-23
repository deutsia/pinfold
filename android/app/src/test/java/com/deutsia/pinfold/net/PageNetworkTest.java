package com.deutsia.pinfold.net;

import static org.junit.Assert.assertEquals;

import androidx.webkit.ProxyConfig;

import org.junit.Test;

import java.util.List;

public class PageNetworkTest {
    @Test
    public void everyAddressLeadsNowhere() {
        ProxyConfig config = PageNetwork.nowhere();
        assertEquals(1, config.getProxyRules().size());
        assertEquals("http://127.0.0.1:1", config.getProxyRules().get(0).getUrl());
        assertEquals(ProxyConfig.MATCH_ALL_SCHEMES, config.getProxyRules().get(0).getSchemeFilter());
        // The one exception is the rule that takes the exceptions for local addresses away.
        assertEquals(List.of("<-loopback>"), config.getBypassRules());
    }
}
