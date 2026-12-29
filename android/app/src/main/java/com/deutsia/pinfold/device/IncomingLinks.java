package com.deutsia.pinfold.device;

import android.content.Intent;
import android.net.Uri;
import com.deutsia.pinfold.BuildConfig;

/** What another app handed over, limited to the forms the manifest announces. */
final class IncomingLinks {
    static final int MAX_LENGTH = 100_000;

    record Incoming(String kind, String value) {}

    private IncomingLinks() {}

    /** Null when there is nothing for the page. */
    static Incoming read(Intent intent) {
        // Opened again from the list of recent apps: the same link would be handled a second time.
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return null;
        try {
            if (Intent.ACTION_VIEW.equals(intent.getAction())) {
                boolean ours = BuildConfig.LINK_SCHEME.equalsIgnoreCase(intent.getScheme());
                // The page knows one form, also in the preview app.
                if (!ours && isWeb(intent.getData())) return checked("link", intent.getDataString());
                return ours ? checked("link", "pinfold:" + intent.getData().getEncodedSchemeSpecificPart()) : null;
            }
            if (Intent.ACTION_SEND.equals(intent.getAction())) {
                CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
                return text == null ? null : checked("text", text.toString());
            }
        } catch (RuntimeException e) {
            // Extras made by another app may not be readable at all.
        }
        return null;
    }

    /** The website, which is also where shared collections are. */
    static boolean isOurs(Uri uri) {
        return "pinfold.deutsia.com".equalsIgnoreCase(uri.getHost());
    }

    /** The addresses in the manifest. Another app can send any other one straight to the activity. */
    private static boolean isWeb(Uri uri) {
        String scheme = uri == null ? null : uri.getScheme();
        String host = uri == null ? null : uri.getHost();
        if (host == null || !("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme))) return false;
        String name = host.toLowerCase(java.util.Locale.ROOT);
        return isOurs(uri) || name.equals("pin.it") || name.equals("pinterest.com") || name.endsWith(".pinterest.com");
    }

    private static Incoming checked(String kind, String value) {
        return value == null || value.isBlank() || value.length() > MAX_LENGTH ? null : new Incoming(kind, value);
    }
}
