package com.deutsia.pinfold;

import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.activity.EdgeToEdge;
import androidx.core.content.ContextCompat;

import com.deutsia.pinfold.device.DevicePlugin;
import com.deutsia.pinfold.media.PlayerPlugin;
import com.deutsia.pinfold.net.MediaInterceptor;
import com.deutsia.pinfold.net.RouterPlugin;
import com.deutsia.pinfold.store.StorePlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(RouterPlugin.class);
        registerPlugin(StorePlugin.class);
        registerPlugin(DevicePlugin.class);
        registerPlugin(PlayerPlugin.class);
        super.onCreate(savedInstanceState);
        // Same layout on every API level: the page draws behind both bars. Before super.onCreate() it would build the
        // window with the splash theme, which has a title bar.
        EdgeToEdge.enable(this);
        // Null when this phone has no usable WebView.
        if (bridge == null) return;

        // The page is parsed after this method returns, so no request of the page gets past the interceptor.
        bridge.setWebViewClient(new MediaInterceptor(bridge));
        WebView web = bridge.getWebView();
        web.setBackgroundColor(ContextCompat.getColor(this, R.color.ground));
        CookieManager.getInstance().setAcceptCookie(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        WebSettings settings = web.getSettings();
        settings.setGeolocationEnabled(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
    }
}
