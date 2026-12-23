package com.deutsia.pinfold.net;

import androidx.annotation.VisibleForTesting;
import androidx.webkit.ProxyConfig;
import androidx.webkit.ProxyController;
import androidx.webkit.WebViewFeature;

/**
 * The WebView has a network of its own, beside the router. The interceptor sees what the page asks for, but not what
 * the WebView asks for itself: it sends the shape of every text field to Google's autofill service. All of that is led
 * to a port where nothing can listen: only the system may open a port this low. What the interceptor answers never
 * gets here.
 */
public final class PageNetwork {
    private PageNetwork() {}

    /** Before the page is loaded. It holds for every WebView of the app, until the process ends. */
    public static void close() {
        // Older than any WebView Pinfold starts with.
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) return;
        ProxyController.getInstance().setProxyOverride(nowhere(), Runnable::run, () -> {});
    }

    @VisibleForTesting
    static ProxyConfig nowhere() {
        // Without the last call, addresses of this phone would go around the rule.
        return new ProxyConfig.Builder().addProxyRule("http://127.0.0.1:1").removeImplicitRules().build();
    }
}
