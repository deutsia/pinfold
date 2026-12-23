package com.deutsia.pinfold.net;

import android.content.Context;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/** Answers everything the page loads: bundled files, pictures through the router, 403 for the rest. */
public class MediaInterceptor extends BridgeWebViewClient {
    private final RouterCore core;

    public MediaInterceptor(Bridge bridge) {
        super(bridge);
        Context context = bridge.getContext();
        // Everything the page may load is answered below, so the WebView itself never needs the network.
        bridge.getWebView().getSettings().setBlockNetworkLoads(true);
        core = Router.get(context).core();
        // Requests of a service worker do not pass through this client. The app has none, so none may load anything.
        ServiceWorkerController workers = ServiceWorkerController.getInstance();
        workers.getServiceWorkerWebSettings().setBlockNetworkLoads(true);
        workers.setServiceWorkerClient(new ServiceWorkerClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                return empty(403);
            }
        });
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        String url = request.getUrl().toString();
        switch (HostPolicy.page(url)) {
            case BUNDLED:
                WebResourceResponse file = super.shouldInterceptRequest(view, request);
                // Null would send the WebView to the network.
                return file == null ? empty(404) : file;
            case INLINE:
                return request.isForMainFrame() ? empty(403) : null;
            case PICTURE:
                boolean plain = "GET".equals(request.getMethod()) && !request.isForMainFrame();
                return plain ? picture(HostPolicy.canonical(url)) : empty(403);
            default:
                return empty(403);
        }
    }

    /** The page never navigates away. Outside links go through DevicePlugin.openExternal. */
    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        return HostPolicy.page(request.getUrl().toString()) != HostPolicy.Page.BUNDLED;
    }

    private WebResourceResponse picture(String canonical) {
        try {
            ImageReply r = core.openImage(canonical);
            return r.status == 200 ? response(200, r.mime, r.body) : empty(r.status);
        } catch (RouteException e) {
            return empty(ImageReply.statusFor(e.code));
        } catch (RuntimeException e) {
            return empty(502);
        }
    }

    private static WebResourceResponse empty(int status) {
        // WebResourceResponse accepts no redirects, and an empty success would look like a picture.
        return response(status >= 400 && status <= 599 ? status : 502, "text/plain", new ByteArrayInputStream(new byte[0]));
    }

    private static WebResourceResponse response(int status, String mime, InputStream body) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        headers.put("X-Content-Type-Options", "nosniff");
        return new WebResourceResponse(mime, null, status, status == 200 ? "OK" : "Failed", headers, body);
    }
}
