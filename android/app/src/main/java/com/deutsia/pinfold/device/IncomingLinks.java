package com.deutsia.pinfold.device;

import android.content.Intent;
import com.deutsia.pinfold.BuildConfig;

/** What another app handed over, limited to the two forms the manifest announces. */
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

    private static Incoming checked(String kind, String value) {
        return value == null || value.isBlank() || value.length() > MAX_LENGTH ? null : new Incoming(kind, value);
    }
}
