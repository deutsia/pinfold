package com.deutsia.pinfold.device;

import android.app.Activity;
import android.webkit.WebView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsCompat.Type;

import com.getcapacitor.Bridge;
import com.getcapacitor.WebViewListener;

import java.util.Locale;

/**
 * Lets the page draw under both bars with a WebView older than 140. Those do not tell the page how large the bars are, so
 * Capacitor makes the page smaller there, and strips of the window's colour are left. Here the page gets the sizes as the
 * variables that app.css reads first.
 */
public final class Edges {
    private static final int TELLS_ITSELF = 140;

    private final WebView web;
    private String script = "";

    private Edges(WebView web) {
        this.web = web;
    }

    /** After Capacitor has set its own listener, which this one replaces. */
    public static void reach(Activity activity, Bridge bridge) {
        String version = WebView.getCurrentWebViewPackage() == null ? "" : WebView.getCurrentWebViewPackage().versionName;
        if (major(version) >= TELLS_ITSELF) return;
        Edges edges = new Edges(bridge.getWebView());
        float density = activity.getResources().getDisplayMetrics().density;
        ViewCompat.setOnApplyWindowInsetsListener(activity.getWindow().getDecorView(), (v, insets) -> {
            Insets bars = insets.getInsets(Type.systemBars() | Type.displayCutout());
            boolean keyboard = insets.isVisible(Type.ime());
            v.setPadding(0, 0, 0, keyboard ? insets.getInsets(Type.ime()).bottom : 0);
            edges.tell(script(bars, keyboard, density));
            // Otherwise some of these WebViews keep the page away from the bars a second time.
            return new WindowInsetsCompat.Builder(insets).setInsets(Type.systemBars() | Type.displayCutout(), Insets.NONE).build();
        });
        bridge.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageCommitVisible(WebView view, String url) {
                edges.tell(edges.script);
            }
        });
    }

    static int major(String version) {
        String first = version == null ? "" : version.split("\\.", 2)[0];
        return first.matches("\\d{1,6}") ? Integer.parseInt(first) : 0;
    }

    /** Rounded up, so that nothing slips under a bar. The keyboard lies over the lower one. */
    static String script(Insets bars, boolean keyboard, float density) {
        int[] px = {bars.top, bars.right, keyboard ? 0 : bars.bottom, bars.left};
        String[] names = {"top", "right", "bottom", "left"};
        // The bars can be known before there is a page.
        StringBuilder s = new StringBuilder("if(document.documentElement){");
        for (int i = 0; i < px.length; i++) {
            s.append(String.format(Locale.ROOT, "document.documentElement.style.setProperty('--safe-area-inset-%s','%dpx');",
                names[i], (int) Math.ceil(px[i] / density)));
        }
        return s.append('}').toString();
    }

    private void tell(String next) {
        script = next;
        web.evaluateJavascript(next, null);
    }
}
