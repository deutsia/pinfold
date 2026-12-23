package com.deutsia.pinfold.net;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

import java.io.ByteArrayInputStream;
import java.util.Collections;

/** Stand-in from W0: serves the bundled files and refuses everything else. N1 adds the pictures. */
public class MediaInterceptor extends BridgeWebViewClient {
    public MediaInterceptor(Bridge bridge) {
        super(bridge);
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        return isBundled(request.getUrl()) ? super.shouldInterceptRequest(view, request) : refused();
    }

    /** The page never navigates away. Outside links go through DevicePlugin.openExternal. */
    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        return !isBundled(request.getUrl());
    }

    private static boolean isBundled(Uri url) {
        String path = url.getPath();
        return "https".equals(url.getScheme())
            && "localhost".equals(url.getHost())
            && url.getPort() == -1
            && path != null
            && !path.startsWith("/_pf/")
            && !path.startsWith("/_capacitor_");
    }

    private static WebResourceResponse refused() {
        return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden",
            Collections.singletonMap("Cache-Control", "no-store"), new ByteArrayInputStream(new byte[0]));
    }
}
